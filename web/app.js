/* ============================================================
   Panel de Trabajos — lógica conectada a Supabase
   ============================================================ */
const SB_URL = 'https://ryvrikqwtvznqwfvtsel.supabase.co';
const SB_KEY = 'sb_publishable_uIhnaPbd4gR5q5C7ue_tyQ_Vyh3w_EJ';
const INGEST_URL = SB_URL + '/functions/v1/ingest-mail';
const sb = supabase.createClient(SB_URL, SB_KEY);

Object.assign(I18N.es, {
  loading: 'Cargando…', logout_short: 'Salir',
  plan_amount: 'Importe del plan', currency: 'Moneda', billing_days: 'Ciclo de pago (días)', every_n_days: 'cada {0} días',
  mark_paid: '✓ Marcar pagado', paid_on: 'Fecha en que pagó', amount: 'Importe', next_due: 'Próximo vencimiento',
  next_due_hint: 'Se calcula sumando {0} días al vencimiento anterior. Podés cambiarlo.', pay_due_was: 'Vencía',
  payments: 'Pagos', no_payments: 'Todavía no hay pagos registrados.', period: 'cubre el vencimiento del',
  pay_late_n: 'Vencido hace {0} d', pay_today: 'Vence hoy', pay_soon_n: 'Vence en {0} d', pay_ok_n: 'Al día · {0} d',
  paid_saved: 'Pago registrado', del_pay_q: '¿Eliminar este pago? La fecha del próximo pago no cambia.',
  st_collected: 'Cobrado este mes', st_overdue: 'Pagos vencidos', error_generic: 'Ocurrió un error: {0}',
  gmail_title: 'Conectar tu Gmail', gmail_sub: 'Un script de Google revisa tu Gmail cada 12 horas y trae a esta bandeja los mails de tus remitentes destacados. Se configura una sola vez.',
  gmail_s1: 'Entrá a script.google.com con la cuenta de Gmail donde recibís los mails y tocá “Nuevo proyecto”.',
  gmail_s2: 'Borrá lo que aparece, pegá el script (botón de abajo) y guardá.',
  gmail_s3: 'Arriba elegí la función “instalar”, tocá “Ejecutar” y aceptá los permisos de Google.',
  gmail_copy: 'Copiar script', gmail_copied: 'Script copiado', gmail_warn: 'El script tiene tu código personal: no lo compartas.',
  hl_needed: 'Primero agregá al menos un remitente destacado.'
});
Object.assign(I18N.en, {
  loading: 'Loading…', logout_short: 'Sign out',
  plan_amount: 'Plan amount', currency: 'Currency', billing_days: 'Billing cycle (days)', every_n_days: 'every {0} days',
  mark_paid: '✓ Mark as paid', paid_on: 'Paid on', amount: 'Amount', next_due: 'Next due date',
  next_due_hint: 'Calculated by adding {0} days to the previous due date. You can change it.', pay_due_was: 'Was due',
  payments: 'Payments', no_payments: 'No payments recorded yet.', period: 'covers the due date of',
  pay_late_n: 'Overdue {0} d', pay_today: 'Due today', pay_soon_n: 'Due in {0} d', pay_ok_n: 'Up to date · {0} d',
  paid_saved: 'Payment recorded', del_pay_q: 'Delete this payment? The next due date will not change.',
  st_collected: 'Collected this month', st_overdue: 'Overdue payments', error_generic: 'Something went wrong: {0}',
  gmail_title: 'Connect your Gmail', gmail_sub: 'A Google script checks your Gmail every 12 hours and brings emails from your highlighted senders into this inbox. One-time setup.',
  gmail_s1: 'Go to script.google.com with the Gmail account that receives the emails and click “New project”.',
  gmail_s2: 'Delete the sample code, paste the script (button below) and save.',
  gmail_s3: 'At the top choose the “instalar” function, click “Run” and accept Google’s permissions.',
  gmail_copy: 'Copy script', gmail_copied: 'Script copied', gmail_warn: 'The script contains your personal code: do not share it.',
  hl_needed: 'Add at least one highlighted sender first.'
});

/* ============================================================ estado */
let db = { users: [], clients: [], works: [], rules: [], mails: [], alerts: [], payments: [] };
let meProfile = null, booted = false, guestData = null, mailChannel = null;
const D = () => guestData || db;
const me = () => meProfile;

const mapUser = p => ({ id: p.id, role: p.role, name: p.name, email: p.email, active: p.active, guestToken: p.guest_token, ingestToken: p.ingest_token });
const mapClient = c => ({ id: c.id, sellerId: c.seller_id, name: c.name, email: c.email, instagram: c.instagram, planName: c.plan_name, planPosts: c.plan_posts, startDate: c.start_date, payDate: c.pay_date, guestToken: c.guest_token, planAmount: c.plan_amount == null ? null : +c.plan_amount, currency: c.currency || 'USD', billingDays: c.billing_days || 30 });
const mapPayment = x => ({ id: x.id, clientId: x.client_id, sellerId: x.seller_id, amount: x.amount == null ? null : +x.amount, currency: x.currency, paidAt: x.paid_at, dueDate: x.due_date });
const mapWork = w => ({ id: w.id, clientId: w.client_id, sellerId: w.seller_id, reelUrl: w.reel_url, before: w.before_url || '', after: w.after_url || '', date: w.date, note: w.note || '' });
const mapMail = m => ({ id: m.id, sellerId: m.seller_id, from: m.from_email, fromName: m.from_name, subject: m.subject, snippet: m.snippet, receivedAt: Date.parse(m.received_at), seen: m.seen, alerted: m.alerted });
const mapAlert = a => ({ id: a.id, sellerId: a.seller_id, mailId: a.mail_id, handle: a.handle, reason: a.reason, note: a.note, createdAt: Date.parse(a.created_at), resolved: a.resolved });

async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
async function loadAll() {
  const [users, clients, works, rules, mails, alerts, payments] = await Promise.all([
    q(sb.from('profiles').select('*').order('created_at')),
    q(sb.from('clients').select('*').order('created_at')),
    q(sb.from('works').select('*').order('date')),
    q(sb.from('mail_rules').select('*').order('created_at')),
    q(sb.from('mails').select('*').order('received_at', { ascending: false }).limit(300)),
    q(sb.from('alerts').select('*').order('created_at', { ascending: false })),
    q(sb.from('payments').select('*').order('paid_at', { ascending: false }))
  ]);
  db = { users: users.map(mapUser), clients: clients.map(mapClient), works: works.map(mapWork), rules, mails: mails.map(mapMail), alerts: alerts.map(mapAlert), payments: payments.map(mapPayment) };
  db.rules = rules.map(r => ({ id: r.id, sellerId: r.seller_id, match: r.match }));
}
async function refresh() { try { await loadAll(); } catch (e) { fail(e); } render(); }
function fail(e) { console.error(e); toast(t('error_generic', e?.message || e)); }

/* ============================================================ helpers */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const go = h => { location.hash = h };
const loc = () => lang === 'en' ? 'en-US' : 'es-AR';
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const fmtShort = d => { if (!d) return '—'; const p = Object.fromEntries(new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(new Date(d + 'T12:00:00')).map(x => [x.type, x.value])); return lang === 'en' ? p.month + ' ' + p.day + ', ' + p.year : p.day + ' ' + String(p.month).replace('.', '') + ' ' + p.year };
const fmtTime = ts => new Date(ts).toLocaleString(loc(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) };
const worksOf = cid => D().works.filter(w => w.clientId === cid).sort((a, b) => (a.date < b.date ? -1 : 1));
const clientsOf = sid => db.clients.filter(c => c.sellerId === sid);
const userName = id => db.users.find(u => u.id === id)?.name || '—';
const baseUrl = () => location.href.split('#')[0];
function toast(m) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = m; document.body.appendChild(el); setTimeout(() => el.remove(), 2600) }
function copy(txt, msg) { navigator.clipboard?.writeText(txt).then(() => toast(msg || t('copied')), () => prompt('', txt)) }
function progress(c) { const used = worksOf(c.id).length; return { used, total: c.planPosts, left: Math.max(0, c.planPosts - used), pct: Math.min(100, Math.round(used / c.planPosts * 100)) } }
function igEmbed(url) { const m = String(url).match(/instagram\.com\/(?:[^/]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/); if (!m) return null; return `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/embed` }
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10) };
function payStatus(c) {
  if (!c.payDate) return { cls: '', txt: '—', days: null };
  const d = Math.round((new Date(c.payDate + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
  if (d < 0) return { cls: 'off', txt: t('pay_late_n', -d), days: d };
  if (d === 0) return { cls: 'warn', txt: t('pay_today'), days: d };
  if (d <= 5) return { cls: 'warn', txt: t('pay_soon_n', d), days: d };
  return { cls: 'ok', txt: t('pay_ok_n', d), days: d };
}
function money(v, cur) {
  if (v == null || v === '') return '—';
  try { return new Intl.NumberFormat(loc(), { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }).format(v) } catch { return v + ' ' + (cur || '') }
}
function igUrl(v) { v = String(v || '').trim(); if (!v) return ''; return /^https?:\/\//i.test(v) ? v : 'https://www.instagram.com/' + normHandle(v) + '/' }
function igLink(c) {
  if (!c.instagram) return '';
  return `<a class="iglink" href="${esc(igUrl(c.instagram))}" target="_blank" rel="noopener" onclick="event.stopPropagation()">@${esc(normHandle(c.instagram))} ↗</a>`;
}
function datesHtml(c) {
  const st = payStatus(c);
  return `<div class="dates"><span>${t('start_date')}: <b>${fmtShort(c.startDate)}</b></span>${c.planAmount != null ? `<span>${t('amount')}: <b>${money(c.planAmount, c.currency)}</b></span>` : ''}</div>
  <div class="payline"><span>${t('pay_next')}: <b>${fmtShort(c.payDate)}</b></span><span class="pill ${st.cls}">${st.txt}</span></div>`;
}
function compress(file) {
  return new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => {
      const img = new Image(); img.onload = () => {
        const max = 1200, s = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = img.width * s; cv.height = img.height * s;
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(b => res({ blob: b, preview: cv.toDataURL('image/jpeg', .6) }), 'image/jpeg', .8);
      }; img.onerror = rej; img.src = r.result
    }; r.onerror = rej; r.readAsDataURL(file)
  })
}
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.l = btn.textContent; btn.textContent = '…' } else if (btn.dataset.l) btn.textContent = btn.dataset.l }

/* ---------- mails ---------- */
const normHandle = s => String(s || '').toLowerCase().trim().replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/^@/, '').replace(/[/?#].*$/, '');
function detectHandle(m) {
  const txt = (m.subject || '') + ' ' + (m.snippet || '');
  const a = [...txt.matchAll(/instagram\.com\/([A-Za-z0-9_.]+)/gi)].map(x => x[1].toLowerCase()).find(h => !['reel', 'reels', 'p', 'tv', 'stories'].includes(h));
  if (a) return a.replace(/\.$/, '');
  const b = txt.match(/(?:^|[\s(:—-])@([A-Za-z0-9_.]{2,30})/);
  return b ? b[1].toLowerCase().replace(/\.$/, '') : null;
}
const rulesOf = sid => db.rules.filter(r => r.sellerId === sid);
const isHighlighted = m => rulesOf(m.sellerId).some(r => (m.from || '').toLowerCase().includes(r.match.toLowerCase().replace(/^@/, '')));
function mailInfo(m) {
  const handle = detectHandle(m), hl = isHighlighted(m);
  const client = handle && clientsOf(m.sellerId).find(c => normHandle(c.instagram) === handle);
  const avail = !handle ? 'nohandle' : !client ? 'missing' : !progress(client).left ? 'full' : 'ok';
  return { handle, hl, client, avail };
}
const pendingHl = sid => db.mails.filter(m => m.sellerId === sid && !m.seen && isHighlighted(m)).length;
const openAlerts = () => db.alerts.filter(a => !a.resolved).length;

/* ============================================================ componentes */
function baSlider(w) {
  const b = w.before ? `<img src="${esc(w.before)}" loading="lazy">` : `<div class="ph">${t('no_before')}</div>`;
  const a = w.after ? `<img class="after" src="${esc(w.after)}" loading="lazy">` : `<div class="ph a after">${t('no_after')}</div>`;
  return `<div class="ba">${b}${a}<div class="handle"></div><span class="tag l">${t('before')}</span><span class="tag r">${t('after')}</span>
  <input type="range" min="0" max="100" value="50" oninput="slide(this)"></div>`;
}
function slide(el) { const p = el.value; const box = el.parentElement; box.querySelector('.after').style.clipPath = `inset(0 0 0 ${p}%)`; box.querySelector('.handle').style.left = p + '%' }
function workCard(w, i, editable) {
  return `<div class="work">${baSlider(w)}<div class="body">
    <div class="row"><b>${t('post_n', i + 1)}</b><span class="muted small">${fmtDate(w.date)}</span></div>
    ${w.note ? `<div class="muted small">${esc(w.note)}</div>` : ''}
    <div class="row" style="margin-top:4px">
      <button class="btn sm" onclick="openReel('${w.id}')">${t('watch_reel')}</button>
      ${editable ? `<span><button class="btn ghost sm" onclick="workModal('${w.clientId}','${w.id}')">${t('edit')}</button> <button class="btn danger sm" onclick="delWork('${w.id}')">✕</button></span>` : ''}
    </div></div></div>`;
}
function lockedCards(c, from) { let h = ''; for (let i = from; i < c.planPosts; i++)h += `<div class="work locked"><div class="lk">🔒</div><b>${t('post_n', i + 1)}</b><div class="small">${t('locked')}</div></div>`; return h }
function ring(p) { return `<div class="ring" style="background:conic-gradient(#ff6735 0%,#e14fd2 ${p.pct}%,#222 ${p.pct}% 100%)"><div class="in"><div><b>${p.used}/${p.total}</b><span class="small muted">${t('published').toLowerCase()}</span></div></div></div>` }
function modal(html, cls = '') { closeModal(); const o = document.createElement('div'); o.className = 'overlay'; o.id = 'ov'; o.innerHTML = `<div class="modal ${cls}">${html}</div>`; o.onclick = e => { if (e.target === o) closeModal() }; document.body.appendChild(o); o.querySelector('input:not([readonly])')?.focus() }
function closeModal() { $('#ov')?.remove() }
function openReel(id) {
  const w = D().works.find(x => x.id === id); const src = igEmbed(w.reelUrl);
  modal(`${src ? `<iframe src="${src}" style="width:100%;height:min(620px,78vh);border:0;background:#fff" allowtransparency="true" allowfullscreen></iframe>` : `<div style="padding:30px" class="muted">${t('not_reel')}</div>`}
  <div style="padding:14px;display:flex;justify-content:space-between;gap:8px"><a class="btn ghost sm" href="${esc(w.reelUrl)}" target="_blank" rel="noopener">${t('open_ig')}</a><button class="btn sm" onclick="closeModal()">${t('close')}</button></div>`, 'wide');
}
const loadingHtml = () => `<div class="login-wrap"><div class="muted">${t('loading')}</div></div>`;

/* ============================================================ router */
function render() {
  const h = location.hash.slice(1) || '/'; const parts = h.split('/').filter(Boolean);
  if (parts[0] === 'invitado' || parts[0] === 'ver') return renderGuest(parts[1]);
  guestData = null;
  if (!booted) { $('#root').innerHTML = loadingHtml(); return }
  const u = me();
  if (!u) return renderLogin();
  if (u.role === 'admin') {
    if (parts[0] === 'vendedor' && parts[1]) return shell(u, 'vendedores', () => sellerDetail(parts[1], true));
    if (parts[0] === 'cliente' && parts[1]) return shell(u, 'vendedores', () => clientDetail(parts[1], true));
    if (parts[0] === 'trabajos') return shell(u, 'trabajos', allWorks);
    if (parts[0] === 'alertas') return shell(u, 'alertas', alertsView);
    return shell(u, 'vendedores', adminHome);
  }
  if (parts[0] === 'cliente' && parts[1]) return shell(u, 'clientes', () => clientDetail(parts[1], false));
  if (parts[0] === 'bandeja') return shell(u, 'bandeja', inbox);
  return shell(u, 'clientes', () => sellerDetail(u.id, false));
}
window.addEventListener('hashchange', () => { if (!$('#ov')) render(); else { closeModal(); render() } });

async function startSession(session) {
  meProfile = null;
  if (!session) return;
  try {
    await loadAll();
    meProfile = db.users.find(u => u.id === session.user.id) || null;
    if (!meProfile || !meProfile.active) { await sb.auth.signOut(); meProfile = null; return 'inactive' }
    subscribeMails();
  } catch (e) { fail(e) }
}
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  await startSession(session);
  booted = true; render();
}

function renderLogin(msg) {
  $('#root').innerHTML = `<div class="login-wrap">${langToggle()}<div class="login">
    <div class="login-art"><div class="brand-big">TU AGENCIA</div></div>
    <form class="login-form" onsubmit="return doLogin(event)">
      <h2 style="font-size:24px">${t('login_title')}</h2>
      <p class="muted" style="margin-top:4px">${t('login_sub')}</p>
      <label>${t('email')}</label><input id="le" type="email" placeholder="@" required autocomplete="username">
      <label>${t('password')}</label><input id="lp" type="password" required autocomplete="current-password">
      <div class="err" id="lerr">${msg || ''}</div>
      <button class="btn" id="lbtn">${t('enter')}</button>
    </form></div></div>`;
}
async function doLogin(e) {
  e.preventDefault(); busy($('#lbtn'), true);
  const { data, error } = await sb.auth.signInWithPassword({ email: $('#le').value.trim().toLowerCase(), password: $('#lp').value });
  if (error) { busy($('#lbtn'), false); $('#lerr').textContent = /banned/i.test(error.message) ? t('inactive') : t('bad_login'); return false }
  const r = await startSession(data.session);
  if (r === 'inactive') return renderLogin(t('inactive'));
  go('/'); render(); return false;
}
async function logout() { mailChannel && sb.removeChannel(mailChannel); mailChannel = null; await sb.auth.signOut(); meProfile = null; db = { users: [], clients: [], works: [], rules: [], mails: [], alerts: [], payments: [] }; go('/'); render() }

const svg = p => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
const ICONS = {
  clientes: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14c2.4.2 4 1.8 4.5 4.5"/>'),
  vendedores: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14c2.4.2 4 1.8 4.5 4.5"/>'),
  bandeja: svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>'),
  trabajos: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m10 9 5 3-5 3z"/>'),
  alertas: svg('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5"/><path d="M12 17.2v.3"/>')
};
function shell(u, active, content) {
  const bd = n => n ? `<span class="badge">${n}</span>` : '';
  const nav = u.role === 'admin'
    ? [['vendedores', t('nav_sellers'), '#/', ''], ['trabajos', t('nav_works'), '#/trabajos', ''], ['alertas', t('nav_alerts'), '#/alertas', bd(openAlerts())]]
    : [['clientes', t('nav_clients'), '#/', ''], ['bandeja', t('nav_inbox'), '#/bandeja', bd(pendingHl(u.id))]];
  $('#root').innerHTML = `<div class="app"><aside class="side">
    <div class="brand"><span class="dot"></span>Panel</div>
    <div class="me-short">${langToggle()}<button class="btn ghost sm" onclick="logout()" >${t('logout_short')}</button></div>
    <nav class="navs">${nav.map(n => `<a class="nav ${n[0] === active ? 'active' : ''}" href="${n[2]}"><span class="ico">${ICONS[n[0]]}</span><span class="lbl">${n[1]}</span>${n[3]}</a>`).join('')}</nav>
    <div class="me"><div style="font-weight:600">${esc(u.name)}</div><div class="muted small">${esc(u.email)}</div><span class="role">${u.role === 'admin' ? t('admin') : t('seller')}</span>
    <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn ghost sm" onclick="logout()">${t('logout')}</button>${langToggle()}</div></div>
  </aside><main class="main">${content()}</main></div>`;
  labelTables();
}
/* en celular las tablas se muestran como tarjetas: cada celda toma el título de su columna */
function labelTables() {
  document.querySelectorAll('table').forEach(tb => {
    const heads = [...tb.querySelectorAll('thead th')].map(th => th.textContent.trim());
    tb.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => td.setAttribute('data-label', heads[i] || '')));
  });
}

/* ---------- ADMIN ---------- */
function adminHome() {
  const sellers = db.users.filter(u => u.role === 'vendedor');
  return `<div class="head"><div><h1>${t('nav_sellers')}</h1><p class="muted">${t('sellers_sub')}</p></div>
    <button class="btn" onclick="sellerModal()">${t('new_seller')}</button></div>
  <div class="stats">
    <div class="card stat"><div class="muted small">${t('st_sellers')}</div><div class="n">${sellers.length}</div></div>
    <div class="card stat"><div class="muted small">${t('st_clients')}</div><div class="n">${db.clients.length}</div></div>
    <div class="card stat"><div class="muted small">${t('st_works')}</div><div class="n">${db.works.length}</div></div>
    <div class="card stat"><div class="muted small">${t('st_pending')}</div><div class="n">${db.clients.reduce((s, c) => s + progress(c).left, 0)}</div></div>
    <div class="card stat"><div class="muted small">${t('st_collected')}</div><div class="n sm">${collectedThisMonth()}</div></div>
    <div class="card stat"><div class="muted small">${t('st_overdue')}</div><div class="n" style="color:${overdueCount() ? 'var(--danger)' : 'inherit'}">${overdueCount()}</div></div>
    <div class="card stat client-card" onclick="go('/alertas')"><div class="muted small">${t('st_alerts')}</div><div class="n" style="color:${openAlerts() ? 'var(--warn)' : 'inherit'}">${openAlerts()}</div></div>
  </div>
  ${sellers.length ? `<div class="card" style="padding:6px;overflow-x:auto"><table><thead><tr><th>${t('col_seller')}</th><th>${t('col_email')}</th><th>${t('col_clients')}</th><th>${t('col_works')}</th><th>${t('col_status')}</th><th></th></tr></thead><tbody>
  ${sellers.map(s => `<tr class="click" onclick="go('/vendedor/${s.id}')"><td><b>${esc(s.name)}</b></td><td class="muted">${esc(s.email)}</td>
    <td>${clientsOf(s.id).length}</td><td>${db.works.filter(w => w.sellerId === s.id).length}</td>
    <td><span class="pill ${s.active ? 'ok' : 'off'}">${s.active ? t('active') : t('inactive_s')}</span></td>
    <td style="text-align:right" onclick="event.stopPropagation()"><button class="btn ghost sm" onclick="sellerModal('${s.id}')">${t('edit')}</button></td></tr>`).join('')}
  </tbody></table></div>` : `<div class="empty">${t('no_sellers')}</div>`}`;
}
function sellerModal(id) {
  const s = id ? db.users.find(u => u.id === id) : { name: '', email: '', active: true };
  modal(`<h2>${id ? t('seller_edit') : t('seller_new')}</h2>
  <form onsubmit="return saveSeller(event,'${id || ''}')">
    <label>${t('name')}</label><input id="sn" value="${esc(s.name)}" required>
    <label>${t('email_user')}</label><input id="se" type="email" value="${esc(s.email)}" required>
    <label>${t('password')} ${id ? `<span class="muted small">${t('pass_keep')}</span>` : ''}</label><input id="sp" type="text" ${id ? '' : 'required'} placeholder="${id ? '••••••' : t('min6')}" minlength="6" autocomplete="new-password">
    ${id ? `<label><input type="checkbox" id="sa" ${s.active ? 'checked' : ''} style="width:auto;margin-right:8px">${t('user_active')}</label>` : ''}
    <div class="err" id="serr"></div>
    <div class="actions"><button type="button" class="btn ghost" onclick="closeModal()">${t('cancel')}</button><button class="btn" id="sbtn">${t('save')}</button></div>
  </form>`);
}
async function saveSeller(e, id) {
  e.preventDefault(); busy($('#sbtn'), true);
  const body = { action: id ? 'update' : 'create', id, name: $('#sn').value.trim(), email: $('#se').value.trim().toLowerCase(), password: $('#sp').value };
  if (id) body.active = $('#sa').checked;
  const { error } = await sb.functions.invoke('admin-users', { body });
  if (error) {
    let code = error.message; try { code = (await error.context.json()).error } catch { }
    busy($('#sbtn'), false); $('#serr').textContent = code === 'EMAIL_USED' ? t('email_used') : t('error_generic', code); return false;
  }
  closeModal(); toast(t('seller_saved')); await refresh(); return false;
}

function collectedThisMonth() {
  const m = today().slice(0, 7), sums = {};
  db.payments.filter(x => (x.paidAt || '').startsWith(m) && x.amount != null).forEach(x => { sums[x.currency] = (sums[x.currency] || 0) + x.amount });
  const k = Object.keys(sums); return k.length ? k.map(c => money(sums[c], c)).join(' · ') : '—';
}
const overdueCount = () => db.clients.filter(c => { const s = payStatus(c); return s.days !== null && s.days < 0 }).length;

function allWorks() {
  const ws = [...db.works].sort((a, b) => a.date < b.date ? 1 : -1);
  return `<div class="head"><div><h1>${t('nav_works')}</h1><p class="muted">${t('works_sub')}</p></div></div>
  ${ws.length ? `<div class="card" style="padding:6px;overflow-x:auto"><table><thead><tr><th>${t('col_date')}</th><th>${t('col_client')}</th><th>${t('col_seller')}</th><th>${t('col_note')}</th><th>${t('col_reel')}</th></tr></thead><tbody>
  ${ws.map(w => { const c = db.clients.find(x => x.id === w.clientId); return `<tr class="click" onclick="go('/cliente/${w.clientId}')"><td>${fmtDate(w.date)}</td><td><b>${esc(c?.name)}</b></td><td class="muted">${esc(userName(w.sellerId))}</td><td class="muted">${esc(w.note)}</td>
  <td onclick="event.stopPropagation()"><button class="btn ghost sm" onclick="openReel('${w.id}')">${t('view')}</button></td></tr>` }).join('')}</tbody></table></div>` : `<div class="empty">${t('no_works')}</div>`}`;
}
function alertsView() {
  const as = [...db.alerts].sort((a, b) => (a.resolved - b.resolved) || (b.createdAt - a.createdAt));
  return `<div class="head"><div><h1>${t('nav_alerts')}</h1><p class="muted">${t('alerts_sub')}</p></div></div>
  ${as.length ? `<div class="card" style="padding:6px;overflow-x:auto"><table><thead><tr><th>${t('col_date')}</th><th>${t('col_seller')}</th><th>${t('col_profile')}</th><th>${t('col_reason')}</th><th>${t('col_mail')}</th><th>${t('col_status')}</th><th></th></tr></thead><tbody>
  ${as.map(a => { const m = db.mails.find(x => x.id === a.mailId); return `<tr><td class="small">${fmtTime(a.createdAt)}</td><td>${esc(userName(a.sellerId))}</td>
    <td><b>${a.handle ? '@' + esc(a.handle) : '—'}</b></td><td><span class="pill warn">${t('reason_' + a.reason)}</span>${a.note ? `<div class="muted small" style="margin-top:4px">${esc(a.note)}</div>` : ''}</td>
    <td class="muted small">${esc(m?.subject || '')}<br>${esc(m?.from || '')}</td>
    <td><span class="pill ${a.resolved ? 'ok' : 'warn'}">${a.resolved ? t('resolved') : t('open_s')}</span></td>
    <td style="text-align:right">${a.resolved ? '' : `<button class="btn ghost sm" onclick="resolveAlert('${a.id}')">${t('resolve')}</button>`}</td></tr>` }).join('')}
  </tbody></table></div>` : `<div class="empty">${t('no_alerts')}</div>`}`;
}
async function resolveAlert(id) { try { await q(sb.from('alerts').update({ resolved: true }).eq('id', id)) } catch (e) { fail(e) } await refresh() }

/* ---------- VENDEDOR ---------- */
function sellerDetail(sid, asAdmin) {
  const s = db.users.find(u => u.id === sid); if (!s) return `<div class="empty">${t('not_found')}</div>`;
  const cs = clientsOf(sid); const gl = `${baseUrl()}#/invitado/${s.guestToken}`;
  return `${asAdmin ? `<div class="crumb" onclick="go('/')">${t('back_sellers')}</div>` : ''}
  <div class="head"><div><h1>${asAdmin ? esc(s.name) : t('nav_clients')}</h1><p class="muted">${t('clients_loaded', cs.length)}</p></div>
  <button class="btn" onclick="clientModal('${sid}')">${t('new_client')}</button></div>
  <div class="card" style="margin-bottom:22px"><h3>${t('guest_link')}</h3><p class="muted small">${t('guest_link_sub')}</p>
    <div class="linkbox"><input readonly value="${gl}"><button class="btn sm" onclick="copy('${gl}')">${t('copy')}</button><a class="btn ghost sm" href="${gl}" target="_blank">${t('open')}</a></div></div>
  ${cs.length ? `<div class="grid">${cs.map(c => {
    const p = progress(c); return `<div class="card client-card" onclick="go('/cliente/${c.id}')">
    <div class="row"><h3>${esc(c.name)}</h3><span class="pill">${esc(c.planName || 'Plan')}</span></div>
    <div class="sub">${igLink(c) || `<span class="muted small ell">${esc(c.email || '')}</span>`}</div>
    <div class="bar"><i style="width:${p.pct}%"></i></div>
    <div class="row small"><span>${t('of_posts', p.used, p.total)}</span><span style="color:${p.left ? 'var(--muted)' : 'var(--ok)'}">${p.left ? t('left_n', p.left) : t('plan_full')}</span></div>
    ${datesHtml(c)}
  </div>`}).join('')}</div>` : `<div class="empty">${t('no_clients')}</div>`}`;
}
function clientModal(sid, id) {
  const c = id ? db.clients.find(x => x.id === id) : { name: '', email: '', instagram: '', planName: 'Plan Mensual', planPosts: 15, startDate: today(), payDate: addDays(today(), 30), planAmount: null, currency: 'USD', billingDays: 30 };
  modal(`<h2>${id ? t('client_edit') : t('client_new')}</h2>
  <form onsubmit="return saveClient(event,'${sid}','${id || ''}')">
    <label>${t('brand_name')}</label><input id="cn" value="${esc(c.name)}" required>
    <div class="field-row"><div><label>${t('email')}</label><input id="ce" type="email" value="${esc(c.email)}"></div>
    <div><label>Instagram</label><input id="ci" value="${esc(c.instagram)}" placeholder="@cuenta"></div></div>
    <div class="field-row"><div><label>${t('plan_name')}</label><input id="cpn" value="${esc(c.planName)}"></div>
    <div><label>${t('plan_posts')}</label><input id="cpp" type="number" min="1" max="500" value="${c.planPosts}" required></div></div>
    <div class="field-row"><div><label>${t('start_date')}</label><input id="csd" type="date" value="${c.startDate || ''}" required></div>
    <div><label>${t('pay_next')}</label><input id="cpd" type="date" value="${c.payDate || ''}" required></div></div>
    <div class="field-row three"><div><label>${t('plan_amount')}</label><input id="cam" type="number" step="0.01" min="0" value="${c.planAmount ?? ''}" placeholder="0"></div>
    <div><label>${t('currency')}</label><select id="ccu">${['USD', 'ARS', 'EUR', 'MXN', 'CLP', 'COP', 'UYU', 'PEN', 'BRL'].map(x => `<option ${x === c.currency ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <div><label>${t('billing_days')}</label><input id="cbd" type="number" min="1" max="366" value="${c.billingDays || 30}" required></div></div>
    <div class="err" id="cerr"></div>
    <div class="actions">${id ? `<button type="button" class="btn danger" style="margin-right:auto" onclick="delClient('${id}')">${t('delete')}</button>` : ''}
    <button type="button" class="btn ghost" onclick="closeModal()">${t('cancel')}</button><button class="btn" id="cbtn">${t('save')}</button></div>
  </form>`);
}
async function saveClient(e, sid, id) {
  e.preventDefault(); busy($('#cbtn'), true);
  const row = { name: $('#cn').value.trim(), email: $('#ce').value.trim(), instagram: $('#ci').value.trim(), plan_name: $('#cpn').value.trim(), plan_posts: Math.max(1, +$('#cpp').value), start_date: $('#csd').value, pay_date: $('#cpd').value, plan_amount: $('#cam').value === '' ? null : +$('#cam').value, currency: $('#ccu').value, billing_days: Math.max(1, +$('#cbd').value || 30) };
  try {
    if (id) await q(sb.from('clients').update(row).eq('id', id));
    else await q(sb.from('clients').insert({ ...row, seller_id: sid }));
  } catch (err) { busy($('#cbtn'), false); $('#cerr').textContent = t('error_generic', err.message); return false }
  closeModal(); toast(t('client_saved')); await refresh(); return false;
}
async function delClient(id) {
  if (!confirm(t('del_client_q'))) return;
  const paths = db.works.filter(w => w.clientId === id).flatMap(w => [w.before, w.after]).map(photoPath).filter(Boolean);
  try { await q(sb.from('clients').delete().eq('id', id)); if (paths.length) await sb.storage.from('works').remove(paths) } catch (e) { fail(e) }
  closeModal(); go('/'); await refresh();
}

function clientDetail(cid, asAdmin) {
  const c = db.clients.find(x => x.id === cid);
  if (!c) return `<div class="empty">${t('not_found')}</div>`;
  const p = progress(c), ws = worksOf(cid); const gl = `${baseUrl()}#/ver/${c.guestToken}`;
  const st = payStatus(c), pays = db.payments.filter(x => x.clientId === cid);
  return `<div class="crumb" onclick="go('${asAdmin ? '/vendedor/' + c.sellerId : '/'}')">← ${asAdmin ? esc(userName(c.sellerId)) : t('nav_clients')}</div>
  <div class="head"><div><h1>${esc(c.name)}</h1><div class="sub">${igLink(c)}${c.email ? `<span class="muted small ell">${esc(c.email)}</span>` : ''}${asAdmin ? `<span class="muted small ell">${t('seller_lbl')}: ${esc(userName(c.sellerId))}</span>` : ''}</div></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" onclick="clientModal('${c.sellerId}','${c.id}')">${t('client_edit')}</button>
  <button class="btn" ${p.left ? '' : `disabled title="${t('plan_full_tip')}"`} onclick="workModal('${c.id}')">${t('register_work')}</button></div></div>
  <div class="stats">
    <div class="card stat"><div class="muted small">${esc(c.planName || 'Plan')}</div><div class="n">${p.total} posts</div></div>
    <div class="card stat"><div class="muted small">${t('published')}</div><div class="n">${p.used}</div><div class="bar"><i style="width:${p.pct}%"></i></div></div>
    <div class="card stat"><div class="muted small">${t('remaining')}</div><div class="n" style="color:${p.left ? 'var(--accent)' : 'var(--ok)'}">${p.left}</div></div>
    <div class="card stat"><div class="muted small">${t('start_date')}</div><div class="n sm">${fmtShort(c.startDate)}</div></div>
    <div class="card stat"><div class="muted small">${t('plan_amount')}</div><div class="n sm">${money(c.planAmount, c.currency)}</div><div class="muted small">${t('every_n_days', c.billingDays)}</div></div>
    <div class="card stat"><div class="muted small">${t('pay_next')}</div><div class="n sm ${st.days !== null && st.days < 0 ? 'late' : ''}">${fmtShort(c.payDate)}</div><span class="pill ${st.cls}" style="margin-top:8px;display:inline-block">${st.txt}</span></div>
  </div>
  <div class="card" style="margin-bottom:22px"><div class="row"><h3>${t('payments')}</h3><button class="btn sm" onclick="payModal('${c.id}')">${t('mark_paid')}</button></div>
    ${pays.length ? `<div class="paylist">${pays.map(x => `<div class="payrow"><div class="ell"><b>${fmtDate(x.paidAt)}</b> <span class="muted small">· ${t('period')} ${fmtDate(x.dueDate)}</span></div><div class="payamt"><b>${money(x.amount, x.currency)}</b><button class="btn danger sm" onclick="delPayment('${x.id}')">✕</button></div></div>`).join('')}</div>` : `<p class="muted small" style="margin-top:8px">${t('no_payments')}</p>`}
  </div>
  <div class="card" style="margin-bottom:22px"><h3>${t('client_link')}</h3><p class="muted small">${t('client_link_sub')}</p>
    <div class="linkbox"><input readonly value="${gl}"><button class="btn sm" onclick="copy('${gl}')">${t('copy')}</button><a class="btn ghost sm" href="${gl}" target="_blank">${t('open')}</a></div></div>
  <div class="grid wgrid">${ws.map((w, i) => workCard(w, i, true)).join('')}${lockedCards(c, ws.length)}</div>`;
}

function payModal(cid) {
  const c = db.clients.find(x => x.id === cid);
  const next = addDays(c.payDate || today(), c.billingDays || 30);
  modal(`<h2>${t('mark_paid')}</h2><p class="muted small" style="margin-top:4px">${esc(c.name)} · ${t('pay_due_was')}: ${fmtDate(c.payDate)}</p>
  <form onsubmit="return savePay(event,'${cid}')">
    <div class="field-row"><div><label>${t('paid_on')}</label><input id="pd" type="date" value="${today()}" required></div>
    <div><label>${t('amount')} (${esc(c.currency)})</label><input id="pa" type="number" step="0.01" min="0" value="${c.planAmount ?? ''}"></div></div>
    <label>${t('next_due')}</label><input id="pn" type="date" value="${next}" required>
    <p class="muted small" style="margin-top:6px">${t('next_due_hint', c.billingDays || 30)}</p>
    <div class="err" id="perr"></div>
    <div class="actions"><button type="button" class="btn ghost" onclick="closeModal()">${t('cancel')}</button><button class="btn" id="pbtn">${t('save')}</button></div>
  </form>`);
}
async function savePay(e, cid) {
  e.preventDefault(); busy($('#pbtn'), true);
  const { error } = await sb.rpc('mark_paid', { p_client: cid, p_paid_at: $('#pd').value, p_amount: $('#pa').value === '' ? null : +$('#pa').value, p_next: $('#pn').value });
  if (error) { busy($('#pbtn'), false); $('#perr').textContent = t('error_generic', error.message); return false }
  closeModal(); toast(t('paid_saved')); await refresh(); return false;
}
async function delPayment(id) {
  if (!confirm(t('del_pay_q'))) return;
  try { await q(sb.from('payments').delete().eq('id', id)) } catch (e) { fail(e) }
  await refresh();
}

let draft = {};
const photoPath = url => { const k = '/object/public/works/'; const i = String(url || '').indexOf(k); return i < 0 ? null : decodeURIComponent(url.slice(i + k.length)) };
function workModal(cid, wid) {
  const w = wid ? db.works.find(x => x.id === wid) : { reelUrl: '', before: '', after: '', date: today(), note: '' };
  draft = { before: w.before, after: w.after, old: { before: w.before, after: w.after } };
  const drop = (k, lbl) => `<div><label>${lbl}</label><div class="drop" onclick="this.querySelector('input').click()">${draft[k] ? `<img src="${esc(draft[k])}">` : t('upload')}<input type="file" accept="image/*" hidden onchange="pick(this,'${k}')"></div></div>`;
  modal(`<h2>${wid ? t('work_edit') : t('work_new')}</h2>
  <form onsubmit="return saveWork(event,'${cid}','${wid || ''}')">
    <label>${t('reel_link')}</label><input id="wr" type="url" value="${esc(w.reelUrl)}" placeholder="https://www.instagram.com/reel/..." required>
    <div class="field-row">${drop('before', t('photo_before'))}${drop('after', t('photo_after'))}</div>
    <div class="field-row"><div><label>${t('pub_date')}</label><input id="wd" type="date" value="${w.date}" required></div>
    <div><label>${t('note_opt')}</label><input id="wn" value="${esc(w.note)}" placeholder="${t('note_ph')}"></div></div>
    <div class="err" id="werr"></div>
    <div class="actions"><button type="button" class="btn ghost" onclick="closeModal()">${t('cancel')}</button><button class="btn" id="wbtn">${t('save')}</button></div>
  </form>`);
}
async function pick(inp, k) {
  const f = inp.files[0]; if (!f) return;
  const r = await compress(f); draft[k] = r;
  const d = inp.parentElement;[...d.childNodes].forEach(n => { if (n !== inp) n.remove() });
  const im = document.createElement('img'); im.src = r.preview; d.prepend(im);
}
async function uploadPhoto(sellerId, v) {
  if (!v || typeof v === 'string') return v || '';
  const path = `${sellerId}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from('works').upload(path, v.blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  return sb.storage.from('works').getPublicUrl(path).data.publicUrl;
}
async function saveWork(e, cid, wid) {
  e.preventDefault();
  const url = $('#wr').value.trim(); if (!igEmbed(url)) { $('#werr').textContent = t('bad_reel'); return false }
  const c = db.clients.find(x => x.id === cid);
  busy($('#wbtn'), true);
  try {
    const before = await uploadPhoto(c.sellerId, draft.before), after = await uploadPhoto(c.sellerId, draft.after);
    const row = { reel_url: url, before_url: before, after_url: after, date: $('#wd').value, note: $('#wn').value.trim() };
    if (wid) await q(sb.from('works').update(row).eq('id', wid));
    else await q(sb.from('works').insert({ ...row, client_id: cid, seller_id: c.sellerId }));
    const stale = ['before', 'after'].filter(k => draft.old[k] && draft.old[k] !== row[k + '_url']).map(k => photoPath(draft.old[k])).filter(Boolean);
    if (stale.length) await sb.storage.from('works').remove(stale);
  } catch (err) {
    busy($('#wbtn'), false);
    $('#werr').textContent = /PLAN_FULL/.test(err.message) ? t('plan_full') : t('error_generic', err.message); return false;
  }
  closeModal(); toast(t('work_saved')); await refresh(); return false;
}
async function delWork(id) {
  if (!confirm(t('del_work_q'))) return;
  const w = db.works.find(x => x.id === id);
  try { await q(sb.from('works').delete().eq('id', id)); const p = [w.before, w.after].map(photoPath).filter(Boolean); if (p.length) await sb.storage.from('works').remove(p) } catch (e) { fail(e) }
  await refresh();
}

/* ---------- BANDEJA DE MAILS ---------- */
let mailFilter = 'all';
function inbox() {
  const u = me();
  let ms = db.mails.filter(m => m.sellerId === u.id).sort((a, b) => b.receivedAt - a.receivedAt);
  if (mailFilter === 'hl') ms = ms.filter(isHighlighted);
  if (mailFilter === 'pending') ms = ms.filter(m => !m.seen);
  const perm = ('Notification' in window) ? Notification.permission : 'denied';
  const fbtn = (k, l) => `<button class="btn sm ${mailFilter === k ? '' : 'ghost'}" onclick="mailFilter='${k}';render()">${l}</button>`;
  return `<div class="head"><div><h1>${t('nav_inbox')}</h1><p class="muted">${t('inbox_sub')}</p></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${perm === 'granted' ? `<span class="pill ok" style="align-self:center">${t('notif_ok')}</span>` : perm === 'denied' ? `<span class="pill off" style="align-self:center">${t('notif_denied')}</span>` : `<button class="btn ghost" onclick="askNotif()">${t('notif_on')}</button>`}
    </div></div>
  <div class="card" style="margin-bottom:16px"><h3>${t('hl_senders')}</h3><p class="muted small">${t('hl_senders_sub')}</p>
    <div class="chips">${rulesOf(u.id).map(r => `<span class="chip">${esc(r.match)}<button onclick="delRule('${r.id}')">✕</button></span>`).join('')}</div>
    <form class="linkbox" style="margin-top:12px" onsubmit="return addRule(event)"><input id="rule" placeholder="${t('sender_ph')}" required><button class="btn sm">${t('add')}</button></form></div>
  <div class="card" style="margin-bottom:20px"><h3>${t('gmail_title')}</h3><p class="muted small">${t('gmail_sub')}</p>
    <ol class="small" style="margin:12px 0 0 18px;line-height:1.8;color:#cfcfcf"><li>${t('gmail_s1')}</li><li>${t('gmail_s2')}</li><li>${t('gmail_s3')}</li></ol>
    <div style="display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap"><button class="btn sm" onclick="copyScript()">${t('gmail_copy')}</button><a class="btn ghost sm" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com ↗</a><span class="muted small">${t('gmail_warn')}</span></div></div>
  <div style="display:flex;gap:8px;margin-bottom:14px">${fbtn('all', t('f_all'))}${fbtn('hl', t('f_hl'))}${fbtn('pending', t('f_pending'))}</div>
  ${ms.length ? ms.map(mailRow).join('') : `<div class="empty">${t('no_mails')}</div>`}`;
}
function mailRow(m) {
  const i = mailInfo(m); let status = '';
  if (i.hl) {
    if (i.avail === 'ok') status = `<div class="okbox">${t('avail_ok', esc(i.client.name), progress(i.client).left)}</div>`;
    else if (i.avail === 'missing') status = `<div class="warnbox">${t('avail_missing', esc(i.handle))}</div>`;
    else if (i.avail === 'full') status = `<div class="warnbox">${t('avail_full', esc(i.client.name))}</div>`;
    else status = `<div class="muted small" style="margin-top:8px">${t('avail_nohandle')}</div>`;
  }
  const acts = [];
  if (i.hl && i.avail === 'ok') acts.push(`<button class="btn sm" onclick="workFromMail('${m.id}')">${t('register_work')}</button>`);
  if (i.hl) acts.push(m.alerted ? `<span class="pill warn">${t('alerted')}</span>` : `<button class="btn warn sm" onclick="alertMail('${m.id}')">${t('alert_btn')}</button>`);
  if (!m.seen) acts.push(`<button class="btn ghost sm" onclick="markSeen('${m.id}')">${t('mark_seen')}</button>`);
  return `<div class="mail ${i.hl ? 'hl' : ''} ${m.seen ? 'seen' : ''}">
    <div class="av">${esc(((m.fromName || m.from || '?')[0]).toUpperCase())}</div>
    <div><div class="row" style="justify-content:flex-start;flex-wrap:wrap"><b>${esc(m.fromName || m.from)}</b><span class="muted small">${esc(m.from)}</span>${i.hl ? `<span class="pill hot">${t('new_post')}</span>` : ''}${i.handle ? `<span class="pill">${t('profile')}: @${esc(i.handle)}</span>` : ''}</div>
      <div class="subj">${esc(m.subject)}</div><div class="muted small">${esc(m.snippet)}</div>${status}</div>
    <div class="acts"><span class="muted small">${fmtTime(m.receivedAt)}</span>${acts.join('')}</div></div>`;
}
async function addRule(e) { e.preventDefault(); const v = $('#rule').value.trim().toLowerCase(); if (v) { try { await q(sb.from('mail_rules').insert({ seller_id: me().id, match: v })) } catch (err) { fail(err) } } await refresh(); return false }
async function delRule(id) { try { await q(sb.from('mail_rules').delete().eq('id', id)) } catch (e) { fail(e) } await refresh() }
async function markSeen(id) { try { await q(sb.from('mails').update({ seen: true }).eq('id', id)) } catch (e) { fail(e) } await refresh() }
async function workFromMail(id) { const m = db.mails.find(x => x.id === id); const i = mailInfo(m); await markSeen(id); go('/cliente/' + i.client.id); setTimeout(() => workModal(i.client.id), 50) }
async function alertMail(id) {
  const m = db.mails.find(x => x.id === id); const i = mailInfo(m);
  const note = prompt(t('alert_note_q'), ''); if (note === null) return;
  try {
    await q(sb.from('alerts').insert({ seller_id: m.sellerId, mail_id: m.id, handle: i.handle, reason: i.avail === 'missing' ? 'missing' : i.avail === 'full' ? 'full' : 'manual', note: note.trim() }));
    await q(sb.from('mails').update({ alerted: true, seen: true }).eq('id', m.id));
    toast(t('alert_sent'));
  } catch (e) { fail(e) }
  await refresh();
}
function askNotif() { if (!('Notification' in window)) return; Notification.requestPermission().then(render) }
function notifyMail(m) {
  const u = me(); if (!u || m.sellerId !== u.id || !isHighlighted(m)) return;
  toast('📩 ' + t('notif_title', m.fromName || m.from));
  if ('Notification' in window && Notification.permission === 'granted') { const n = new Notification(t('notif_title', m.fromName || m.from), { body: m.subject }); n.onclick = () => { window.focus(); go('/bandeja') } }
}
function subscribeMails() {
  const u = me(); if (!u || u.role !== 'vendedor' || mailChannel) return;
  mailChannel = sb.channel('mails-' + u.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mails', filter: 'seller_id=eq.' + u.id }, payload => {
      const m = mapMail(payload.new); if (db.mails.some(x => x.id === m.id)) return;
      db.mails.unshift(m); notifyMail(m); if (!$('#ov')) render();
    }).subscribe();
}
function copyScript() {
  const u = me();
  if (!rulesOf(u.id).length) return toast(t('hl_needed'));
  copy(GMAIL_SCRIPT.replace('{{URL}}', INGEST_URL).replace('{{TOKEN}}', u.ingestToken), t('gmail_copied'));
}
const GMAIL_SCRIPT = `// Panel de Trabajos — revisa Gmail cada 12 horas
// 1) Elegí la función "instalar" arriba y tocá Ejecutar (solo la primera vez).
const URL_APP = '{{URL}}';
const TOKEN = '{{TOKEN}}'; // código personal: no lo compartas

function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarMails').timeBased().everyHours(12).create();
  revisarMails();
}

function revisarMails() {
  var reglas = llamar({ action: 'rules' }).matches || [];
  if (!reglas.length) return;
  var desde = reglas.map(function (r) { return r.replace(/^@/, ''); }).join(' OR ');
  var hilos = GmailApp.search('from:(' + desde + ') newer_than:2d', 0, 100);
  var mails = [];
  hilos.forEach(function (h) {
    h.getMessages().forEach(function (m) {
      var f = m.getFrom(), p = f.match(/^(.*?)\\s*<(.+)>$/);
      mails.push({
        gmail_id: m.getId(),
        from_email: p ? p[2] : f,
        from_name: p ? p[1].replace(/"/g, '') : '',
        subject: m.getSubject(),
        snippet: m.getPlainBody().slice(0, 600),
        received_at: m.getDate().toISOString()
      });
    });
  });
  if (mails.length) llamar({ action: 'ingest', mails: mails });
}

function llamar(datos) {
  datos.token = TOKEN;
  var r = UrlFetchApp.fetch(URL_APP, { method: 'post', contentType: 'application/json', payload: JSON.stringify(datos), muteHttpExceptions: true });
  return JSON.parse(r.getContentText());
}
`;

/* ---------- INVITADO (solo lectura, sin login) ---------- */
let guestTab = null;
async function renderGuest(tok) {
  if (!guestData || guestData.token !== tok) {
    $('#root').innerHTML = loadingHtml();
    const { data, error } = await sb.rpc('guest_view', { p_token: tok || '' });
    if (error || !data) { guestData = null; $('#root').innerHTML = `<div class="login-wrap">${langToggle()}<div class="empty" style="max-width:420px">${t('bad_link')}</div></div>`; return }
    guestData = { token: tok, clients: data.clients.map(mapClient), works: data.works.map(mapWork) };
  }
  const clients = guestData.clients;
  if (!clients.length) { $('#root').innerHTML = `<div class="login-wrap">${langToggle()}<div class="empty" style="max-width:420px">${t('bad_link')}</div></div>`; return }
  if (!clients.find(c => c.id === guestTab)) guestTab = clients[0].id;
  const c = clients.find(x => x.id === guestTab), p = progress(c), ws = worksOf(c.id);
  $('#root').innerHTML = `<div class="guest-top"><div class="brand" style="padding:0"><span class="dot"></span>Panel</div><div style="display:flex;gap:10px;align-items:center"><span class="pill">${t('guest_badge')}</span>${langToggle()}</div></div>
  ${clients.length > 1 ? `<div class="tabs">${clients.map(x => `<div class="tab ${x.id === guestTab ? 'active' : ''}" onclick="guestTab='${x.id}';render()">${esc(x.name)}</div>`).join('')}</div>` : ''}
  <div class="guest-main">
    <div class="hero">${ring(p)}<div><h1>${esc(c.name)}</h1><div class="muted">${esc(c.planName || 'Plan')} · ${t('contracted', p.total)}</div>
      <div class="kpis"><div><b>${p.used}</b><span class="muted small">${t('published')}</span></div><div><b style="color:var(--accent)">${p.left}</b><span class="muted small">${t('remaining')}</span></div><div><b>${p.pct}%</b><span class="muted small">${t('progress')}</span></div>
      <div><b style="font-size:16px">${fmtDate(c.startDate)}</b><span class="muted small">${t('start_date')}</span></div><div><b style="font-size:16px">${fmtDate(c.payDate)}</b><span class="muted small">${t('pay_next')}</span></div></div></div></div>
    <div class="row" style="margin-bottom:14px;flex-wrap:wrap"><h2>${t('works')}</h2><span class="muted small">${t('slide_hint')}</span></div>
    <div class="grid wgrid">${ws.map((w, i) => workCard(w, i, false)).join('')}${lockedCards(c, ws.length)}</div>
  </div>`;
}

render();
boot();
