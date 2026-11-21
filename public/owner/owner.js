/* Effixia — aplikasi Owner (mobile-first) */
const O = { staff: null, settings: {}, tab: 'home', data: null, products: [], q: '' };
const root = $('#root');
window.addEventListener('effixia:logout', () => location.reload());
const dAdd = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const chg = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);

(async function boot() {
  const s = await api.get('/api/settings/public').catch(() => ({}));
  applyTheme(s.theme_color);
  O.staff = await ensureLogin(root, { title: 'Aplikasi Owner', subtitle: 'Khusus pemilik & manajer', storeName: s.store_name, logo: '📈' });
  if (!['owner', 'admin'].includes(O.staff.role)) {
    root.innerHTML = '<div class="pin-screen"><div class="pin-card"><div class="pin-logo">🔒</div><h2>Khusus pemilik</h2><p class="muted">Akun ini tidak punya akses owner.</p><a class="btn btn-primary btn-block" href="/waiter/">Buka aplikasi Pelayan</a></div></div>';
    return;
  }
  O.settings = s;
  root.innerHTML = `<div class="oapp"><header class="app-head"><div class="grow"><h1 id="title">${esc(s.store_name)}</h1><div class="muted small" id="sub"></div></div><span class="conn" id="conn"></span></header><div id="ptr"></div><main class="page" id="page"></main></div>
    <nav class="tabbar" id="tabbar" style="max-width:640px;margin:0 auto">
      <button data-t="home"><span class="ti">📊</span>Ringkasan</button><button data-t="orders"><span class="ti">📋</span>Pesanan<span class="count hidden" id="c-p"></span></button>
      <button data-t="menu"><span class="ti">🍔</span>Menu</button><button data-t="me"><span class="ti">👤</span>Akun</button></nav>`;
  $$('#tabbar button').forEach((b) => (b.onclick = () => { haptic(8); O.tab = b.dataset.t; render(); scrollTo(0, 0); }));
  pullToRefresh($('#ptr'), load);
  await load();
  let t;
  connectEvents((e) => { if (['order', 'catalog'].includes(e.type)) { clearTimeout(t); t = setTimeout(load, 1500); } if (e.type === 'order' && e.new_self_order) { chime('new'); haptic(); } },
    (ok) => { $('#conn').classList.toggle('off', !ok); });
  setInterval(load, 120000);
  installNudge('Owner', 'owner');
})();

async function load() {
  const t = todayStr();
  try {
    const [today, yday, week, open, shift, prods] = await Promise.all([
      api.get(`/api/admin/reports?from=${t}&to=${t}`), api.get(`/api/admin/reports?from=${dAdd(t, -1)}&to=${dAdd(t, -1)}`),
      api.get(`/api/admin/reports?from=${dAdd(t, -6)}&to=${t}`), api.get('/api/orders?scope=open'), api.get('/api/shifts/current'), api.get('/api/admin/products'),
    ]);
    O.data = { today, yday, week, open, shift }; O.products = prods;
    lsSet('effixia_owner_cache', { data: O.data, products: prods, at: Date.now() });
  } catch (e) {
    const c = lsGet('effixia_owner_cache', null);
    if (!c) return toast(e.message, 'bad');
    O.data = c.data; O.products = c.products; toast('Offline — data per ' + new Date(c.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }), 'warn');
  }
  render();
}
function render() {
  if (!O.data) return;
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.t === O.tab));
  const pending = O.data.open.filter((o) => o.status === 'pending').length;
  $('#c-p').textContent = pending; $('#c-p').classList.toggle('hidden', !pending);
  $('#sub').textContent = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
  ({ home, orders, menu, me })[O.tab]();
}

function home() {
  const { today, yday, week, open, shift } = O.data; const s = today.summary;
  const c = chg(s.net, yday.summary.net);
  const days = [...Array(7)].map((_, i) => dAdd(todayStr(), i - 6));
  const dm = Object.fromEntries(week.by_day.map((d) => [d.day, d.total]));
  const mx = Math.max(1, ...days.map((d) => dm[d] || 0));
  const top = (today.by_item.length ? today.by_item : week.by_item).slice(0, 5); const mt = Math.max(1, ...top.map((x) => x.qty));
  const pay = today.by_payment; const mp = Math.max(1, ...pay.map((x) => x.total));
  const unpaid = open.filter((o) => o.payment_status === 'unpaid');
  $('#page').innerHTML = `
    <div class="hero"><div style="opacity:.9;font-weight:600">Penjualan hari ini</div><div class="big">${rp(s.net)}</div>
      <span class="chg">${c >= 0 ? '▲' : '▼'} ${Math.abs(c)}% vs kemarin (${rp(yday.summary.net)})</span>
      <div class="minis"><div><b>${fmtNum(s.transactions)}</b><span>Transaksi</span></div><div><b>${rp(s.avg)}</b><span>Rata-rata</span></div><div><b>${rp(s.profit)}</b><span>Laba kotor</span></div></div></div>
    <div class="sec"><h3><span class="dot" style="color:var(--ok)"></span> Live sekarang</h3><div class="live">
      <div class="${open.some((o) => o.status === 'pending') ? 'hot' : ''}"><b>${open.filter((o) => o.status === 'pending').length}</b><span>Konfirmasi</span></div>
      <div><b>${open.filter((o) => ['queued', 'preparing'].includes(o.kitchen_status)).length}</b><span>Di dapur</span></div>
      <div><b>${open.filter((o) => o.kitchen_status === 'ready').length}</b><span>Siap</span></div>
      <div><b>${unpaid.length}</b><span>Belum bayar</span></div></div>
      <div class="row between small" style="margin-top:10px"><span class="muted">Tagihan terbuka</span><b>${rp(unpaid.reduce((a, o) => a + o.total, 0))}</b></div>
      <div class="row between small" style="margin-top:4px"><span class="muted">Shift kasir</span><b>${shift ? `${esc(shift.staff_name || '')} · kas ${rp(shift.expected_cash)}` : '<span style="color:var(--bad)">Belum dibuka</span>'}</b></div></div>
    <div class="sec"><h3>📅 7 hari terakhir <span class="muted small" style="font-weight:600">${rp(week.summary.net)}</span></h3>
      <div class="spark">${days.map((d) => `<div class="b ${d === todayStr() ? 'today' : ''}"><div class="c" style="height:${((dm[d] || 0) / mx) * 100}%"></div><span>${new Date(d + 'T00:00').toLocaleDateString('id-ID', { weekday: 'narrow' })}</span></div>`).join('')}</div></div>
    <div class="sec"><h3>🏆 Terlaris ${today.by_item.length ? 'hari ini' : '(7 hari)'}</h3>${top.map((x) => `<div class="hb"><span class="t ellipsis">${esc(x.name)}</span><div class="tr"><div class="f" style="width:${(x.qty / mt) * 100}%"></div></div><span class="v">${fmtNum(x.qty)}×</span></div>`).join('') || '<div class="muted small">Belum ada penjualan</div>'}</div>
    <div class="sec"><h3>💳 Pembayaran hari ini</h3>${pay.map((x) => `<div class="hb"><span class="t">${esc(x.method)}</span><div class="tr"><div class="f" style="width:${(x.total / mp) * 100}%"></div></div><span class="v">${rp(x.total)}</span></div>`).join('') || '<div class="muted small">Belum ada pembayaran</div>'}</div>
    ${today.low_stock.length ? `<div class="sec" style="border-color:var(--warn)"><h3>⚠️ Stok menipis</h3>${today.low_stock.map((p) => `<div class="row between small" style="padding:4px 0"><span>${esc(p.name)}</span><span class="badge ${p.stock <= 0 ? 'badge-bad' : 'badge-warn'}">${p.stock}</span></div>`).join('')}<button class="btn btn-sm btn-soft" style="margin-top:8px" id="gostock">Atur stok →</button></div>` : ''}
    <div class="sec"><h3>📝 Ringkasan hari ini</h3><pre id="daily" style="white-space:pre-wrap;font-family:var(--font);margin:0;line-height:1.6;font-size:13px" class="muted">Memuat…</pre>
      <a class="btn btn-block btn-soft" id="daily-wa" target="_blank" style="margin-top:10px">💬 Bagikan ke WhatsApp</a></div>
    <div class="row" style="margin-top:12px"><a class="btn grow" href="/admin/#/analytics">🧠 Analitik</a><a class="btn grow" href="/admin/#/reviews">💬 Ulasan</a><a class="btn grow" href="/pos/">🧾 Kasir</a></div>`;
  api.get('/api/admin/daily-summary').then((r) => { if (!$('#daily')) return; $('#daily').textContent = r.text.replace(/\*/g, ''); $('#daily-wa').href = 'https://wa.me/?text=' + encodeURIComponent(r.text); }).catch(() => { if ($('#daily')) $('#daily').textContent = '-'; });
  if ($('#gostock')) $('#gostock').onclick = () => { O.tab = 'menu'; render(); };
}
function orders() {
  const list = O.data.open;
  $('#page').innerHTML = list.length ? list.map((o) => { const [kl, kc] = KITCHEN[o.kitchen_status] || ['', '']; return `<div class="orow">
    <div class="row between"><b style="font-size:17px">${esc(o.queue_label || '#' + o.code)}</b>${o.status === 'pending' ? '<span class="badge badge-warn">Perlu konfirmasi</span>' : `<span class="badge ${kc}">${kl}</span>`}</div>
    <div class="row wrap small" style="gap:6px;margin:6px 0">${o.table_name ? `<span class="badge badge-brand">🪑 ${esc(o.table_name)}</span>` : `<span class="badge">${ORDER_TYPE_SHORT[o.type]}</span>`}${o.source === 'self' ? '<span class="badge badge-info">📱 Online</span>' : ''}<span class="badge ${o.payment_status === 'paid' ? 'badge-ok' : 'badge-bad'}">${o.payment_status === 'paid' ? 'Lunas' : 'Belum bayar'}</span><span class="badge">⏱ ${ago(o.created_at)}</span></div>
    <div class="small muted">${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</div><div class="row between" style="margin-top:6px"><span class="small">${esc(o.customer_name || o.staff_name || '')}</span><b>${rp(o.total)}</b></div></div>`; }).join('')
    : '<div class="empty"><div class="ico">☕</div>Tidak ada pesanan aktif</div>';
}
function menu() {
  const q = O.q.toLowerCase();
  const list = O.products.filter((p) => !q || p.name.toLowerCase().includes(q));
  $('#page').innerHTML = `<input class="input" id="mq" placeholder="Cari menu…" value="${esc(O.q)}" style="margin-bottom:8px">
    <div class="muted small" style="margin-bottom:6px">Matikan saklar untuk menandai menu <b>habis</b> — langsung hilang dari kasir & menu online.</div>
    <div class="sec" style="margin-top:0">${list.map((p) => `<div class="mrow" data-id="${p.id}">${thumb(p, 42)}<div class="grow"><b>${esc(p.name)}</b><div class="muted small">${rp(p.price)}</div></div>
      ${p.track_stock ? `<div class="stockctl"><button data-s="-1">−</button><b>${p.stock}</b><button data-s="1">+</button></div>` : ''}
      <label class="switch"><input type="checkbox" ${p.available ? 'checked' : ''}><span></span></label></div>`).join('')}</div>`;
  const mq = $('#mq');
  mq.oninput = (e) => { O.q = e.target.value; const pos = mq.selectionStart; menu(); const n = $('#mq'); n.focus(); n.setSelectionRange(pos, pos); };
  $$('.mrow').forEach((r) => {
    const p = O.products.find((x) => x.id === +r.dataset.id);
    $('input[type=checkbox]', r).onchange = async (e) => {
      try { await api.put('/api/admin/products/' + p.id, { available: e.target.checked }); p.available = e.target.checked ? 1 : 0; haptic(); toast(`${p.name}: ${p.available ? 'tersedia' : 'HABIS'}`, p.available ? 'ok' : 'warn'); }
      catch (x) { toast(x.message, 'bad'); e.target.checked = !e.target.checked; }
    };
    $$('[data-s]', r).forEach((b) => (b.onclick = async () => {
      const ns = Math.max(0, p.stock + +b.dataset.s);
      try { await api.put('/api/admin/products/' + p.id, { stock: ns }); p.stock = ns; haptic(5); $('.stockctl b', r).textContent = ns; } catch (x) { toast(x.message, 'bad'); }
    }));
  });
}
function me() {
  $('#page').innerHTML = `<div class="sec" style="margin-top:0"><div class="row"><div class="pin-logo" style="width:50px;height:50px;font-size:24px;margin:0">📈</div><div><b style="font-size:17px">${esc(O.staff.name)}</b><div class="muted">${esc(O.staff.role_label || O.staff.role)}</div></div></div></div>
    <div class="col" style="margin-top:12px">
      <button class="btn btn-lg btn-block" id="push">🔔 Notifikasi pesanan online & panggilan</button>
      ${canInstall() ? '<button class="btn btn-lg btn-block" id="inst">📲 Install aplikasi Owner</button>' : ''}
      <button class="btn btn-lg btn-block" id="acc">👤 Akun saya (PIN & perangkat)</button>
      <button class="btn btn-lg btn-block" id="theme">🌓 Tema: ${themeLabel()}</button>
      <a class="btn btn-lg btn-block" href="/admin/">⚙️ Back Office lengkap</a>
      <a class="btn btn-lg btn-block" href="/waiter/">🙋 Aplikasi Pelayan</a>
      <button class="btn btn-lg btn-block btn-bad" id="out">Keluar</button></div>`;
  $('#push').onclick = staffPushFlow;
  $('#acc').onclick = openAccount;
  $('#theme').onclick = (e) => { cycleTheme(); e.target.textContent = '🌓 Tema: ' + themeLabel(); };
  if ($('#inst')) $('#inst').onclick = () => doInstall('Owner');
  $('#out').onclick = async () => { await api.post('/api/auth/logout').catch(() => { }); Auth.token = null; location.reload(); };
}
