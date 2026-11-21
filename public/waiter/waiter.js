/* Effixia — aplikasi Pelayan (mobile-first) */
const W = { staff: null, settings: {}, categories: [], products: [], tables: [], orders: [], calls: [], tab: 'tables', knownReady: new Set() };
const root = $('#root');
const uid = () => Math.random().toString(36).slice(2, 9);
window.addEventListener('effixia:logout', () => location.reload());

(async function boot() {
  const s = await api.get('/api/settings/public').catch(() => lsGet('effixia_w_settings', {}));
  applyTheme(s.theme_color);
  W.staff = await ensureLogin(root, { title: 'Aplikasi Pelayan', storeName: s.store_name, logo: '🙋' });
  if (W.staff.role === 'kitchen') { location.href = '/kitchen/'; return; }
  await loadCatalog();
  shell();
  await Promise.all([loadOrders(true), loadCalls()]);
  let t;
  connectEvents((e) => {
    if (e.type === 'order') { clearTimeout(t); t = setTimeout(loadOrders, 250); }
    if (e.type === 'waiter') { chime('alert'); haptic([120, 60, 120]); toast(`🔔 ${e.table}: ${e.reason}`, 'warn'); loadCalls(); }
    if (e.type === 'waiter_done') loadCalls();
    if (e.type === 'waitlist') loadCalls();
    if (e.type === 'catalog') loadCatalog();
  }, (ok) => { if (ok) { loadOrders(); loadCalls(); } });
  setInterval(render, 30000);
  installNudge('Pelayan', 'waiter');
})();

async function loadCatalog() {
  try { const r = await api.get('/api/catalog'); lsSet('effixia_w_catalog', r); lsSet('effixia_w_settings', r.settings); Object.assign(W, { categories: r.categories, products: r.products, tables: r.tables, settings: r.settings }); }
  catch { const r = lsGet('effixia_w_catalog', null); if (r) Object.assign(W, { categories: r.categories, products: r.products, tables: r.tables, settings: r.settings }); }
}
async function loadOrders(first) {
  try { W.orders = await api.get('/api/orders?scope=open'); } catch { return; }
  const ready = W.orders.filter((o) => o.kitchen_status === 'ready');
  const fresh = ready.filter((o) => !W.knownReady.has(o.id));
  W.knownReady = new Set(ready.map((o) => o.id));
  if (!first && fresh.length) { chime('ready'); haptic([200, 80, 200]); toast(`🍽 ${fresh.map((o) => o.queue_label + (o.table_name ? ' · ' + o.table_name : '')).join(', ')} siap diantar!`, 'ok'); }
  render();
}
async function loadCalls() {
  [W.calls, W.waitlist] = await Promise.all([api.get('/api/waiter-calls').catch(() => W.calls), api.get('/api/waitlist').catch(() => W.waitlist || [])]);
  render();
}

function shell() {
  root.innerHTML = `<div class="wapp"><header class="app-head"><h1 id="title"></h1><span class="conn" id="conn"></span></header><div id="ptr-slot"></div><main class="page" id="page"></main></div>
    <nav class="tabbar" id="tabbar" style="max-width:640px;margin:0 auto">
      <button data-t="tables"><span class="ti">🪑</span>Meja</button>
      <button data-t="orders"><span class="ti">🍽</span>Antar<span class="count hidden" id="c-ready"></span></button>
      <button data-t="calls"><span class="ti">🔔</span>Panggilan<span class="count hidden" id="c-calls"></span></button>
      <button data-t="me"><span class="ti">👤</span>Akun</button>
    </nav>`;
  $$('#tabbar button').forEach((b) => (b.onclick = () => { haptic(8); W.tab = b.dataset.t; render(); scrollTo(0, 0); }));
  pullToRefresh($('#ptr-slot'), async () => { await Promise.all([loadOrders(), loadCalls()]); });
}
function render() {
  if (!$('#page')) return;
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.t === W.tab));
  const ready = W.orders.filter((o) => o.kitchen_status === 'ready');
  const badge = (sel, n) => { const c = $(sel); c.textContent = n; c.classList.toggle('hidden', !n); };
  badge('#c-ready', ready.length); badge('#c-calls', W.calls.length + (W.waitlist || []).filter((w) => w.status === 'waiting').length);
  const titles = { tables: 'Meja', orders: 'Siap diantar', calls: 'Panggilan', me: 'Akun' };
  $('#title').textContent = titles[W.tab];
  ({ tables: renderTables, orders: renderOrders, calls: renderCalls, me: renderMe })[W.tab]();
}

// ---------------------------------------------------------------- MEJA
function tableOrders(id) { return W.orders.filter((o) => o.table_id === id && o.status !== 'cancelled'); }
function renderTables() {
  const areas = [...new Set(W.tables.map((t) => t.area || 'Lainnya'))];
  const callTables = new Set(W.calls.map((c) => c.table_id));
  $('#page').innerHTML = `<div class="row" style="margin-bottom:4px"><button class="btn btn-soft grow" id="takeaway">🛍 Pesanan takeaway</button></div>`
    + areas.map((a) => `<div class="area">${esc(a)}</div><div class="tgrid">${W.tables.filter((t) => (t.area || 'Lainnya') === a).map((t) => {
      const os = tableOrders(t.id);
      const ready = os.some((o) => o.kitchen_status === 'ready');
      const cls = ready ? 'ready' : os.length ? 'busy' : '';
      const s = ready ? '● Siap antar' : os.length ? `${rp(os.reduce((x, o) => x + (o.payment_status === 'unpaid' ? o.total : 0), 0))} · ${ago(os[0].created_at)}` : `Kosong · ${t.seats} kursi`;
      return `<button class="tb ${cls}" data-id="${t.id}">${callTables.has(t.id) ? '<span class="bell">🔔</span>' : ''}<span class="n">${esc(t.name)}</span><span class="s">${s}</span></button>`;
    }).join('')}</div>`).join('');
  $$('.tb').forEach((b) => (b.onclick = () => { haptic(); openTable(W.tables.find((t) => t.id === +b.dataset.id)); }));
  $('#takeaway').onclick = () => compose({ table: null, order: null });
}
function openTable(t) {
  const os = tableOrders(t.id);
  const calls = W.calls.filter((c) => c.table_id === t.id);
  const m = openModal({
    title: `🪑 ${esc(t.name)}`,
    body: `${calls.map((c) => `<div class="callrow" style="padding:10px"><span class="ic">🔔</span><div class="grow"><b>${esc(c.reason)}</b><div class="muted small">${ago(c.at)} lalu</div></div><button class="btn btn-sm btn-ok" data-done="${c.id}">Selesai</button></div>`).join('')}
      ${os.length ? os.map((o) => orderCard(o, true)).join('') : '<div class="empty" style="padding:24px"><div class="ico">🍽️</div>Meja kosong</div>'}`,
    foot: `${os.some((o) => o.payment_status === 'unpaid') ? '<button class="btn" id="bill">🧾 Cetak bill</button>' : ''}<button class="btn btn-primary grow" id="new">${os.length ? '＋ Tambah pesanan' : '＋ Pesanan baru'}</button>`,
    onMount: (el) => {
      bindOrderCards(el, () => m.close());
      $$('[data-done]', el).forEach((b) => (b.onclick = async () => { await api.post(`/api/waiter-calls/${b.dataset.done}/done`); haptic(); m.close(); loadCalls(); }));
      $('#new', el).onclick = () => { m.close(); const open = os.find((o) => o.payment_status === 'unpaid'); compose({ table: t, order: open || null }); };
      if ($('#bill', el)) $('#bill', el).onclick = () => { const o = os.find((x) => x.payment_status === 'unpaid'); printHTML(receiptHTML(o, W.settings)); };
    },
  });
}

// ---------------------------------------------------------------- ANTAR
function orderCard(o, compact) {
  const [kl, kc] = KITCHEN[o.kitchen_status] || ['', ''];
  return `<div class="wcard ${o.kitchen_status === 'ready' ? 'ready' : ''}">
    <div class="row between"><span class="q">${esc(o.queue_label || '#' + o.code)}</span>${o.status === 'pending' ? '<span class="badge badge-warn">Menunggu kasir</span>' : `<span class="badge ${kc}">${kl}</span>`}</div>
    <div class="row wrap" style="gap:6px;margin:6px 0">${o.table_name ? `<span class="badge badge-brand">🪑 ${esc(o.table_name)}</span>` : `<span class="badge">${ORDER_TYPE_SHORT[o.type]}</span>`}${o.customer_name ? `<span class="badge">👤 ${esc(o.customer_name)}</span>` : ''}<span class="badge">⏱ ${ago(o.sent_at || o.created_at)}</span>${o.payment_status === 'paid' ? '<span class="badge badge-ok">Lunas</span>' : ''}</div>
    <div class="small" style="color:var(--ink-2)">${o.items.map((i) => `<div>${i.qty}× <b>${esc(i.name)}</b>${i.options.length ? ` <span class="muted">(${esc(optText(i.options))})</span>` : ''}${i.note ? ` <i style="color:var(--warn)">“${esc(i.note)}”</i>` : ''}</div>`).join('')}</div>
    ${o.kitchen_status === 'ready' ? `<button class="btn btn-ok btn-lg btn-block" data-served="${o.id}" style="margin-top:10px">✓ Sudah diantar</button>` : ''}
    ${!compact && o.payment_status === 'unpaid' && o.status !== 'pending' ? `<div class="row" style="margin-top:8px"><span class="muted small grow">Total ${rp(o.total)}</span><button class="btn btn-sm" data-add="${o.id}">＋ Tambah item</button></div>` : ''}
  </div>`;
}
function bindOrderCards(el, after) {
  $$('[data-served]', el).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api.post(`/api/orders/${b.dataset.served}/kitchen`, { status: 'served' }); haptic(20); toast('Ditandai sudah diantar ✓', 'ok'); after?.(); loadOrders(); }
    catch (e) { toast(e.message, 'bad'); b.disabled = false; }
  }));
  $$('[data-add]', el).forEach((b) => (b.onclick = () => { const o = W.orders.find((x) => x.id === +b.dataset.add); after?.(); compose({ table: W.tables.find((t) => t.id === o.table_id) || null, order: o }); }));
}
function renderOrders() {
  const ready = W.orders.filter((o) => o.kitchen_status === 'ready');
  const cooking = W.orders.filter((o) => ['queued', 'preparing'].includes(o.kitchen_status) || o.status === 'pending');
  $('#page').innerHTML = (ready.length ? ready.map((o) => orderCard(o)).join('') : '<div class="empty"><div class="ico">✨</div>Tidak ada yang perlu diantar</div>')
    + (cooking.length ? `<div class="area">Sedang disiapkan (${cooking.length})</div>${cooking.map((o) => orderCard(o)).join('')}` : '');
  bindOrderCards($('#page'));
}

// ---------------------------------------------------------------- PANGGILAN
function renderCalls() {
  setTimeout(renderWaitlistW, 0);
  $('#page').innerHTML = W.calls.length ? W.calls.map((c) => `<div class="callrow"><span class="ic">${c.reason === 'Minta bill' ? '🧾' : '🙋'}</span><div class="grow"><b style="font-size:16px">${esc(c.table)}</b><div>${esc(c.reason)} · <span class="muted">${ago(c.at)} lalu</span></div></div><button class="btn btn-ok" data-done="${c.id}">Selesai</button></div>`).join('')
    : '<div class="empty"><div class="ico">🔕</div>Belum ada panggilan dari meja</div>';
  $$('[data-done]').forEach((b) => (b.onclick = async () => { b.disabled = true; await api.post(`/api/waiter-calls/${b.dataset.done}/done`).catch(() => { }); haptic(); loadCalls(); }));
}

// ---------------------------------------------------------------- AKUN
function renderMe() {
  $('#page').innerHTML = `<div class="wcard"><div class="row"><div class="pin-logo" style="width:52px;height:52px;font-size:24px;margin:0">🙋</div><div><b style="font-size:17px">${esc(W.staff.name)}</b><div class="muted">${esc(W.staff.role_label || W.staff.role)} · ${esc(W.settings.store_name || '')}</div></div></div></div>
    <div class="col">
      <button class="btn btn-lg btn-block" id="push">🔔 Aktifkan notifikasi “siap antar”</button>
      ${canInstall() ? '<button class="btn btn-lg btn-block" id="inst">📲 Install aplikasi Pelayan</button>' : ''}
      <button class="btn btn-lg btn-block" id="acc">👤 Akun saya (PIN & perangkat)</button>
      <button class="btn btn-lg btn-block" id="theme">🌓 Tema: ${themeLabel()}</button>
      <a class="btn btn-lg btn-block" href="/pos/">🧾 Buka Kasir</a>
      <button class="btn btn-lg btn-block btn-bad" id="out">Keluar</button>
    </div>
    <p class="muted small center" style="margin-top:16px">Tarik layar ke bawah untuk memuat ulang.</p>`;
  $('#push').onclick = staffPushFlow;
  $('#acc').onclick = openAccount;
  $('#theme').onclick = (e) => { cycleTheme(); e.target.textContent = '🌓 Tema: ' + themeLabel(); };
  if ($('#inst')) $('#inst').onclick = () => doInstall('Pelayan');
  $('#out').onclick = async () => { await api.post('/api/auth/logout').catch(() => { }); Auth.token = null; location.reload(); };
}

// ---------------------------------------------------------------- INPUT PESANAN
function compose({ table, order }) {
  const cart = [];
  let cat = 'all'; let q = ''; let name = order?.customer_name || '';
  const el = document.createElement('div');
  el.className = 'composer';
  document.body.appendChild(el);
  const close = () => el.remove();
  const unitOf = (l) => l.p.price + l.options.reduce((a, o) => a + o.price, 0);
  const draw = () => {
    const list = W.products.filter((p) => (q ? p.name.toLowerCase().includes(q) : cat === 'all' || String(p.category_id) === cat));
    const count = cart.reduce((a, l) => a + l.qty, 0);
    const sum = cart.reduce((a, l) => a + unitOf(l) * l.qty, 0);
    el.innerHTML = `<div class="ch">
        <div class="row"><button class="btn btn-ghost btn-icon" id="x">←</button><div class="grow"><b style="font-size:17px">${table ? esc(table.name) : '🛍 Takeaway'}</b><div class="muted small">${order ? `Tambah ke ${esc(order.queue_label || '#' + order.code)}` : 'Pesanan baru'}</div></div>
          ${cart.length ? `<button class="btn btn-sm" id="review">🧾 ${count}</button>` : ''}</div>
        ${!order ? `<input class="input" id="nm" placeholder="Nama pelanggan (opsional)" value="${esc(name)}">` : ''}
        <input class="input" id="q" placeholder="Cari menu…" value="${esc(q)}">
        <div class="cats-s">${[{ id: 'all', name: 'Semua', icon: '✨' }, ...W.categories].map((c) => `<button class="chip ${String(cat) === String(c.id) ? 'active' : ''}" data-c="${c.id}">${esc(c.icon || '')} ${esc(c.name)}</button>`).join('')}</div>
      </div>
      <div class="cb">${list.map((p) => { const n = cart.filter((l) => l.p.id === p.id).reduce((a, l) => a + l.qty, 0); return `<div class="prow ${p.sold_out ? 'sold' : ''}" data-id="${p.id}">${thumb(p, 48)}<div class="grow"><div class="pn">${esc(p.name)}</div><div class="pp">${rp(p.price)}${p.options.length ? ' <span class="muted" style="font-weight:600">· varian</span>' : ''}</div></div>
        ${p.sold_out ? '<span class="badge badge-bad">Habis</span>' : `<button class="addbtn">＋${n ? `<span class="c">${n}</span>` : ''}</button>`}</div>`; }).join('') || '<div class="empty">Menu tidak ditemukan</div>'}</div>
      ${cart.length ? `<div class="sendbar"><button class="btn btn-primary" id="send"><span>👨‍🍳 Kirim ke dapur · ${count} item</span><span>${rp(sum)}</span></button></div>` : ''}`;
    $('#x', el).onclick = async () => { if (cart.length && !(await confirmDialog('Batalkan input pesanan ini?', { ok: 'Ya, batalkan', danger: true }))) return; close(); };
    if ($('#nm', el)) $('#nm', el).oninput = (e) => { name = e.target.value; };
    const qi = $('#q', el); qi.oninput = (e) => { q = e.target.value.toLowerCase(); const pos = qi.selectionStart; draw(); const n = $('#q', el); n.focus(); n.setSelectionRange(pos, pos); };
    $$('.cats-s .chip', el).forEach((b) => (b.onclick = () => { cat = b.dataset.c; q = ''; draw(); }));
    $$('.prow', el).forEach((r) => (r.onclick = () => {
      const p = W.products.find((x) => x.id === +r.dataset.id);
      if (p.sold_out) return toast('Menu sedang habis', 'warn');
      if (!p.options.length) { const ex = cart.find((l) => l.p.id === p.id && !l.options.length && !l.note); ex ? ex.qty++ : cart.push({ key: uid(), p, qty: 1, options: [], note: '' }); haptic(); draw(); return; }
      pickOptions(p, (line) => { cart.push({ key: uid(), p, ...line }); haptic(); draw(); });
    }));
    if ($('#review', el)) $('#review', el).onclick = review;
    if ($('#send', el)) $('#send', el).onclick = send;
  };
  const review = () => {
    const m = openModal({
      title: 'Daftar pesanan',
      body: cart.map((l) => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line-2)" data-k="${l.key}"><div class="grow"><b>${esc(l.p.name)}</b>${l.options.length ? `<div class="muted small">${esc(optText(l.options))}</div>` : ''}${l.note ? `<div class="small" style="color:var(--warn)">“${esc(l.note)}”</div>` : ''}</div>
        <div class="qty" style="display:flex;gap:4px;align-items:center"><button class="btn btn-sm btn-icon" data-d="-1">−</button><b style="min-width:22px;text-align:center">${l.qty}</b><button class="btn btn-sm btn-icon" data-d="1">+</button></div></div>`).join(''),
      foot: '<button class="btn btn-primary btn-block" data-close>Selesai</button>',
      onMount: (mel) => $$('[data-k]', mel).forEach((row) => $$('[data-d]', row).forEach((b) => (b.onclick = () => {
        const l = cart.find((x) => x.key === row.dataset.k); l.qty += +b.dataset.d;
        if (l.qty <= 0) cart.splice(cart.indexOf(l), 1);
        m.close(); draw(); if (cart.length) review();
      }))),
    });
  };
  const send = async () => {
    const btn = $('#send', el); btn.disabled = true;
    const items = cart.map((l) => ({ product_id: l.p.id, qty: l.qty, note: l.note, options: l.options.map((o) => ({ group: o.group, choice: o.choice })) }));
    try {
      let o;
      if (order) {
        const cur = await api.get('/api/orders/' + order.id);
        o = await withApproval((ap) => api.put('/api/orders/' + order.id, { ...ap,
          type: cur.type, table_id: cur.table_id, customer_name: cur.customer_name, customer_phone: cur.customer_phone, note: cur.note,
          discount_type: cur.discount_type === 'voucher' ? '' : cur.discount_type, discount_value: cur.discount_value, voucher_code: cur.voucher_code, points_redeem: cur.points_redeemed || 0,
          items: [...cur.items.map((i) => ({ id: i.id, product_id: i.product_id, qty: i.qty, note: i.note, options: i.options })), ...items], send: true,
        }));
      } else {
        o = await api.post('/api/orders', { type: table ? 'dine_in' : 'take_away', table_id: table?.id || null, customer_name: name, items, send: true });
      }
      haptic([30, 40, 30]); chime('new');
      toast(`Terkirim ke dapur · ${o.queue_label}`, 'ok');
      close(); loadOrders();
    } catch (e) { toast(e.message, 'bad'); btn.disabled = false; }
  };
  draw();
}
function pickOptions(p, done) {
  const sel = {}; p.options.forEach((g) => { sel[g.name] = new Set(g.required && !g.multi ? [g.choices[0]?.name] : []); });
  let qty = 1;
  const price = () => p.price + p.options.reduce((a, g) => a + g.choices.filter((c) => sel[g.name].has(c.name)).reduce((x, c) => x + (+c.price || 0), 0), 0);
  openModal({
    title: esc(p.name),
    body: p.options.map((g) => `<div style="margin-bottom:14px" data-g="${esc(g.name)}"><div class="row" style="margin-bottom:8px"><b>${esc(g.name)}</b>${g.required ? '<span class="badge badge-bad">Wajib</span>' : ''}</div>
      <div class="row wrap">${g.choices.map((c) => `<button class="opt-choice" data-c="${esc(c.name)}">${esc(c.name)}${+c.price ? ` <small>+${fmtNum(c.price)}</small>` : ''}</button>`).join('')}</div></div>`).join('')
      + '<div class="field"><label>Catatan</label><input class="input" id="nt" placeholder="mis. tanpa es"></div>',
    foot: '<div class="stepper" style="display:flex;align-items:center;gap:6px"><button class="btn btn-icon" id="m">−</button><b id="qv" style="min-width:24px;text-align:center">1</b><button class="btn btn-icon" id="pl">+</button></div><button class="btn btn-primary grow" id="ok"></button>',
    onMount: (el, m) => {
      const draw = () => { $$('[data-g]', el).forEach((ge) => $$('[data-c]', ge).forEach((b) => b.classList.toggle('on', sel[ge.dataset.g].has(b.dataset.c)))); $('#qv', el).textContent = qty; $('#ok', el).textContent = `Tambah · ${rp(price() * qty)}`; };
      $$('[data-g]', el).forEach((ge) => { const g = p.options.find((x) => x.name === ge.dataset.g); $$('[data-c]', ge).forEach((b) => (b.onclick = () => { const s = sel[g.name]; if (g.multi) s.has(b.dataset.c) ? s.delete(b.dataset.c) : s.add(b.dataset.c); else if (s.has(b.dataset.c) && !g.required) s.clear(); else { s.clear(); s.add(b.dataset.c); } haptic(5); draw(); })); });
      $('#m', el).onclick = () => { qty = Math.max(1, qty - 1); draw(); };
      $('#pl', el).onclick = () => { qty++; draw(); };
      $('#ok', el).onclick = () => {
        const miss = p.options.find((g) => g.required && !sel[g.name].size);
        if (miss) return toast(`Pilih ${miss.name}`, 'warn');
        const options = []; p.options.forEach((g) => g.choices.forEach((c) => sel[g.name].has(c.name) && options.push({ group: g.name, choice: c.name, price: +c.price || 0 })));
        m.close(); done({ qty, options, note: $('#nt', el).value.trim() });
      };
      draw();
    },
  });
}

// ---------------------------------------------------------------- WAITING LIST (di tab Panggilan)
function renderWaitlistW() {
  const wl = (W.waitlist || []).filter((w) => ['waiting', 'called'].includes(w.status));
  const page = $('#page'); if (W.tab !== 'calls' || !page) return;
  const box = document.createElement('div');
  box.innerHTML = `<div class="area">🧍 Waiting list (${wl.length})</div>` + (wl.length ? wl.map((w) => `<div class="wcard" data-w="${w.id}" style="${w.status === 'called' ? 'border-color:var(--warn)' : ''}">
    <div class="row between"><span class="q">${esc(w.label)}</span><span class="badge ${w.status === 'called' ? 'badge-warn' : 'badge-info'}">${w.status === 'called' ? 'Dipanggil' : 'Menunggu ' + ago(w.created_at)}</span></div>
    <div style="margin:4px 0 10px"><b>${esc(w.name)}</b> · 👥 ${w.party_size}${w.table_name ? ' · 🪑 ' + esc(w.table_name) : ''}</div>
    <div class="row"><button class="btn grow" data-a="call">📣 Panggil</button><button class="btn btn-ok grow" data-a="seat">✓ Sudah duduk</button></div></div>`).join('') : '<div class="muted small" style="padding:6px 2px">Tidak ada tamu menunggu</div>');
  page.appendChild(box);
  $$('[data-w]', box).forEach((card) => {
    const w = wl.find((x) => x.id === +card.dataset.w);
    $$('[data-a]', card).forEach((b) => (b.onclick = () => {
      const busy = new Set(W.orders.filter((o) => o.table_id).map((o) => o.table_id));
      const free = W.tables.filter((t) => !busy.has(t.id));
      const go = async (tid) => { try { await api.post(`/api/waitlist/${w.id}/${b.dataset.a}`, { table_id: tid }); haptic(20); toast(b.dataset.a === 'call' ? `${w.label} dipanggil 📣` : 'Tamu sudah duduk ✓', 'ok'); loadCalls(); } catch (e) { toast(e.message, 'bad'); } };
      if (w.table_id) return go(w.table_id);
      openModal({ title: `Meja untuk ${esc(w.name)} (${w.party_size} orang)`, body: `<div class="tgrid">${free.map((t) => `<button class="tb" data-t="${t.id}"><span class="n">${esc(t.name)}</span><span class="s">👥 ${t.seats}</span></button>`).join('') || '<div class="muted">Tidak ada meja kosong</div>'}</div>`,
        foot: '<button class="btn btn-block" id="nt">Tanpa pilih meja</button>',
        onMount: (m, h) => { $$('[data-t]', m).forEach((x) => (x.onclick = () => { h.close(); go(+x.dataset.t); })); $('#nt', m).onclick = () => { h.close(); go(null); }; } });
    }));
  });
}
