/* Effixia POS — aplikasi kasir */
const st = {
  staff: null, settings: {}, categories: [], products: [], tables: [],
  cat: 'all', search: '', cart: null, voucher: null, orders: [], view: 'sell',
  shift: null, calls: [], orderFilter: 'all', orderQuery: '', historyDate: todayStr(), history: [],
};
const root = $('#root');
const isMgr = () => ['owner', 'admin'].includes(st.staff?.role);
const uid = () => Math.random().toString(36).slice(2, 10);
window.addEventListener('effixia:logout', () => location.reload());

boot();
async function boot() {
  const status = await api.get('/api/setup/status').catch(() => ({ setup_done: true }));
  if (!status.setup_done) { location.href = '/'; return; }
  const s = await api.get('/api/settings/public').catch(() => ({}));
  applyTheme(s.theme_color);
  st.staff = await ensureLogin(root, { title: 'Masuk Kasir', storeName: s.store_name, logo: s.logo_emoji });
  if (st.staff.role === 'kitchen') { location.href = '/kitchen/'; return; }
  await loadCatalog();
  st.cart = newCart();
  renderShell();
  await Promise.all([loadOrders(), loadShift(), loadCalls(), loadWaitlist()]);
  connectEvents(onEvent, (ok) => { $('#conn')?.classList.toggle('off', !ok); if (ok) { loadOrders(); loadCalls(); syncOffline(); } });
  setInterval(() => { if (['orders', 'tables'].includes(st.view)) renderView(); }, 30000);
  window.addEventListener('effixia:queue', renderQueuePill);
  renderQueuePill(); syncOffline();
  if (!st.shift && navigator.onLine) openShiftModal();
  installNudge('Kasir', 'pos');
}

async function loadCatalog() {
  let r;
  try { r = await api.get('/api/catalog'); lsSet('effixia_pos_catalog', r); }
  catch (e) { r = lsGet('effixia_pos_catalog', null); if (!r) throw e; toast('Mode offline — memakai menu tersimpan', 'warn'); }
  Object.assign(st, { categories: r.categories, products: r.products, tables: r.tables, settings: r.settings, promos: r.promos || [] });
  applyTheme(st.settings.theme_color);
}
let ordersTimer;
function loadOrdersSoon() { clearTimeout(ordersTimer); ordersTimer = setTimeout(loadOrders, 250); }
async function loadOrders() {
  try { st.orders = await api.get('/api/orders?scope=open'); } catch (e) { if (!e.offline) toast(e.message, 'bad'); return; }
  const pending = st.orders.filter((o) => o.status === 'pending').length;
  ['#cnt-orders', '#tcnt-orders'].forEach((sel) => { const c = $(sel); if (c) { c.textContent = pending; c.classList.toggle('hidden', !pending); } });
  if (['orders', 'tables'].includes(st.view)) renderView();
}
async function loadShift() {
  st.shift = await api.get('/api/shifts/current').catch(() => null);
  const b = $('#shift-btn');
  if (b) b.innerHTML = st.shift ? `<span class="dot" style="color:var(--ok)"></span><span class="lbl">Shift ${fmtTime(st.shift.opened_at)}</span>` : '<span class="dot" style="color:var(--bad)"></span><span class="lbl">Buka Shift</span>';
}

function newCart() {
  // default: restoran = makan di tempat; kafe/bakery/kedai = takeaway (paling sering)
  return { id: null, code: null, queue_label: null, status: null, type: st.settings.tables_enabled === '1' && st.settings.business_type === 'resto' ? 'dine_in' : 'take_away',
    table_id: null, customer_name: '', customer_phone: '', note: '', items: [], discount_type: '', discount_value: 0, voucher_code: '' };
}
function resetCart() { st.cart = newCart(); st.voucher = null; renderCart(); renderGrid(); }
// promo aktif berubah tergantung jam — hitung ulang tiap menit
setInterval(() => { if (st.cart?.items.length) renderCart(); }, 60000);

// ================================================================ SHELL
function renderShell() {
  const s = st.settings;
  const wlOn = s.waitlist_enabled !== '0' || s.reservation_enabled !== '0';
  const initials = st.staff.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  root.innerHTML = `<div class="app">
    <header class="topbar">
      <div class="brand"><div class="brand-logo">${esc(s.logo_emoji || '☕')}</div><div class="brand-name ellipsis">${esc(s.store_name)}</div></div>
      <nav class="nav" id="nav">
        <button data-view="sell">🧾 Kasir</button>
        <button data-view="orders">📋 Pesanan <span class="count hidden" id="cnt-orders"></span></button>
        ${s.tables_enabled === '1' ? '<button data-view="tables">🪑 Meja</button>' : ''}
        ${wlOn ? '<button data-view="waitlist">🧍 Antre & Reservasi <span class="count hidden" id="cnt-wl"></span></button>' : ''}
        <button data-view="history">🕘 Riwayat</button>
      </nav>
      <div class="top-right">
        <button class="btn btn-sm hidden" id="q-pill" title="Transaksi offline menunggu sinkron"></button>
        <span class="conn" id="conn" title="Status koneksi realtime"></span>
        <button class="btn btn-ghost btn-icon bell" id="bell" title="Panggilan dari meja">🔔<span class="count hidden" id="cnt-calls"></span></button>
        <button class="btn btn-sm" id="shift-btn">Shift</button>
        <button class="user-btn" id="user-btn"><span class="avatar">${esc(initials)}</span><span class="uname"><b>${esc(st.staff.name)}</b></span></button>
      </div>
    </header>
    <div class="views">
      <section class="view" id="v-sell">
        <div class="catalog">
          <div class="catalog-head">
            <div class="search"><input class="input" id="q" placeholder="Cari menu…" autocomplete="off"><span class="kbd">/</span></div>
            <div class="cats" id="cats"></div>
          </div>
          <div class="grid" id="grid"></div>
        </div>
        <aside class="cart" id="cart"></aside>
        <button class="btn btn-primary cart-fab" id="fab"></button>
      </section>
      <section class="view" id="v-orders"></section>
      <section class="view" id="v-tables"></section>
      <section class="view" id="v-history"></section>
      <section class="view" id="v-waitlist"></section>
    </div>
    <nav class="tabbar pos-tabbar" id="tabbar">
      <button data-view="sell"><span class="ti">🧾</span>Kasir</button>
      <button data-view="orders"><span class="ti">📋</span>Pesanan<span class="count hidden" id="tcnt-orders"></span></button>
      ${s.tables_enabled === '1' ? '<button data-view="tables"><span class="ti">🪑</span>Meja</button>' : ''}
      ${wlOn ? '<button data-view="waitlist"><span class="ti">🧍</span>Antre<span class="count hidden" id="tcnt-wl"></span></button>' : ''}
      <button data-view="history"><span class="ti">🕘</span>Riwayat</button>
      <button data-menu><span class="ti">☰</span>Menu</button>
    </nav>
  </div>`;
  $$('#nav button, #tabbar button[data-view]').forEach((b) => (b.onclick = () => { haptic(8); setView(b.dataset.view); }));
  $('#tabbar [data-menu]').onclick = openUserMenu;
  $('#q-pill').onclick = async () => { const r = await OfflineQueue.sync(); toast(r.synced ? `${r.synced} transaksi tersinkron` : navigator.onLine ? 'Belum bisa sinkron: ' + (OfflineQueue.list()[0]?.error || 'coba lagi') : 'Masih offline', r.synced ? 'ok' : 'warn'); if (r.synced) { loadOrders(); loadShift(); } };
  $('#q').oninput = (e) => { st.search = e.target.value; renderGrid(); };
  $('#q').onkeydown = (e) => { if (e.key === 'Enter') { const p = filteredProducts()[0]; if (p) { addProduct(p); e.target.select(); } } };
  $('#fab').onclick = () => $('#cart').classList.add('open');
  $('#bell').onclick = openCalls;
  $('#shift-btn').onclick = () => (st.shift ? openCloseShift() : openShiftModal());
  $('#user-btn').onclick = openUserMenu;
  document.addEventListener('keydown', (e) => {
    if ($('.modal-backdrop') || $('.pin-screen')) return;
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') { e.preventDefault(); setView('sell'); $('#q').focus(); }
    if (e.key === 'F9') { e.preventDefault(); doPay(); }
  });
  renderCats(); renderGrid(); renderCart(); loadShift();
  setView('sell');
}
function setView(v) {
  st.view = v;
  $$('#nav button, #tabbar button[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('#cart')?.classList.remove('open');
  $$('.view').forEach((x) => x.classList.toggle('active', x.id === 'v-' + v));
  renderView();
}
function renderView() {
  if (st.view === 'waitlist') renderWaitlist();
  if (st.view === 'orders') renderOrders();
  else if (st.view === 'tables') renderTables();
  else if (st.view === 'history') renderHistory();
}

// ================================================================ CATALOG
function renderCats() {
  const counts = {};
  st.products.forEach((p) => { counts[p.category_id] = (counts[p.category_id] || 0) + 1; });
  const cats = [{ id: 'all', name: 'Semua', icon: '✨' }, ...(st.products.some((p) => p.recommended) ? [{ id: 'rec', name: 'Favorit', icon: '⭐' }] : []), ...st.categories.filter((c) => counts[c.id])];
  $('#cats').innerHTML = cats.map((c) => `<button class="chip ${String(st.cat) === String(c.id) ? 'active' : ''}" data-id="${c.id}">${esc(c.icon || '')} ${esc(c.name)}</button>`).join('')
    + '<button class="chip" id="custom-item" style="border-style:dashed">✏️ Item custom</button>';
  $('#custom-item').onclick = () => openCustomItem();
  $$('#cats .chip[data-id]').forEach((b) => (b.onclick = () => { st.cat = b.dataset.id; renderCats(); renderGrid(); }));
}
function filteredProducts() {
  const q = st.search.trim().toLowerCase();
  return st.products.filter((p) => {
    if (q) return p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
    if (st.cat === 'all') return true;
    if (st.cat === 'rec') return p.recommended;
    return String(p.category_id) === String(st.cat);
  });
}
function renderGrid() {
  const list = filteredProducts();
  const inCart = {};
  st.cart.items.forEach((i) => { inCart[i.product_id] = (inCart[i.product_id] || 0) + i.qty; });
  $('#grid').innerHTML = list.length ? list.map((p) => `
    <button class="pcard ${p.sold_out ? 'soldout' : ''}" data-id="${p.id}">
      ${thumb(p, 0)}
      ${p.sold_out ? '<span class="badge badge-bad tag">Habis</span>' : p.track_stock && p.stock <= 5 ? `<span class="badge badge-warn tag">Sisa ${p.stock}</span>` : ''}
      ${inCart[p.id] ? `<span class="incart">${inCart[p.id]}</span>` : ''}
      <div class="pname">${esc(p.name)}</div>
      <div class="row between"><span class="pprice">${rp(p.price)}</span>${p.options.length ? '<span class="muted small">+ varian</span>' : ''}</div>
    </button>`).join('') : `<div class="empty" style="grid-column:1/-1"><div class="ico">🔍</div>Menu tidak ditemukan</div>`;
  $$('#grid .pcard').forEach((b) => (b.onclick = () => addProduct(st.products.find((p) => p.id === +b.dataset.id))));
}

// ================================================================ CART
function addProduct(p) {
  if (!p) return;
  if (p.sold_out) return toast(`${p.name} sedang habis`, 'warn');
  if (p.options.length) return openProductModal(p);
  addLine(p, [], '', 1);
}
function sig(opts) { return opts.map((o) => o.group + ':' + o.choice).sort().join('|'); }
const CHANNEL_LABEL = { '': 'Langsung', gofood: 'GoFood', grabfood: 'GrabFood', shopeefood: 'ShopeeFood' };
const channelMarkup = () => { try { return JSON.parse(st.settings.channel_markup || '{}'); } catch { return {}; } };
/** harga satuan efektif: harga dasar → markup ojol (dibulatkan Rp100) → diskon item */
function unitOf(i) {
  let b = i.unit_price;
  const m = st.cart?.channel ? +(channelMarkup()[st.cart.channel] || 0) : 0;
  if (m && !i.custom) b = Math.round((b * (1 + m / 100)) / 100) * 100;
  return Math.round((b * (100 - (i.disc_pct || 0))) / 100);
}
/** harga dasar item dari server (tanpa markup & diskon) agar bisa dihitung ulang di kasir */
function baseOf(i) {
  if (i.custom) return i.orig_price ?? i.unit_price;
  const p = st.products.find((x) => x.id === i.product_id);
  return p ? p.price + (i.options || []).reduce((a, o) => a + (+o.price || 0), 0) : (i.orig_price ?? i.unit_price);
}
const mapItem = (i) => ({ key: uid(), id: i.id, product_id: i.product_id, name: i.name, unit_price: baseOf(i), qty: i.qty, options: i.options, note: i.note,
  sent: !!i.sent, disc_pct: i.disc_pct || 0, custom: !!i.custom, station: i.station });
function discChips(cur = 0) {
  const P = [0, 10, 20, 25, 50, 100];
  return `<div class="field" style="margin-top:14px"><label>🏷 Diskon item ini</label><div class="row wrap" id="li-disc" style="gap:6px">${P.map((v) => `<button class="chip ${cur === v ? 'active' : ''}" data-d="${v}" style="height:32px">${v ? v + '%' : 'Tanpa'}</button>`).join('')}
    <input class="input" id="li-dc" inputmode="numeric" placeholder="lain %" style="width:86px;height:32px" value="${P.includes(cur) ? '' : cur}"></div></div>`;
}
function bindDisc(el, onChange) {
  let v = null;
  $$('#li-disc [data-d]', el).forEach((b) => (b.onclick = () => { v = +b.dataset.d; $('#li-dc', el).value = ''; $$('#li-disc [data-d]', el).forEach((x) => x.classList.toggle('active', x === b)); onChange?.(v); }));
  $('#li-dc', el).oninput = (e) => { v = Math.min(100, num(e.target.value)); $$('#li-disc [data-d]', el).forEach((x) => x.classList.remove('active')); onChange?.(v); };
  return () => v;
}
function openCustomItem(line) {
  const d = line ? { ...line } : { name: '', unit_price: 0, qty: 1, station: 'kitchen', note: '', disc_pct: 0 };
  openModal({
    title: line ? 'Edit item custom' : '✏️ Item custom (harga bebas)',
    body: `<div class="col"><div class="field"><label>Nama item</label><input class="input" id="ci-n" value="${esc(d.name)}" placeholder="mis. Kue ulang tahun, Biaya kirim" autofocus></div>
      <div class="grid-2"><div class="field"><label>Harga satuan</label><div class="input-group"><span class="prefix">Rp</span><input class="input tnum" id="ci-p" inputmode="numeric" value="${d.unit_price ? fmtNum(d.unit_price) : ''}"></div></div>
      <div class="field"><label>Jumlah</label><input class="input" id="ci-q" inputmode="numeric" value="${d.qty}"></div></div>
      <div class="field"><label>Dikirim ke</label><select class="input" id="ci-s"><option value="kitchen">🍳 Dapur</option><option value="bar">🥤 Bar</option><option value="none">📦 Tidak perlu dapur</option></select></div>
      <div class="field"><label>Catatan</label><input class="input" id="ci-note" value="${esc(d.note)}"></div></div>${discChips(d.disc_pct)}
      <p class="muted small">Item custom tercatat di log audit.</p>`,
    foot: `${line ? '<button class="btn btn-bad btn-icon" id="ci-del">🗑</button>' : ''}<div class="grow"></div><button class="btn" data-close>Batal</button><button class="btn btn-primary" id="ci-ok">${line ? 'Simpan' : 'Tambah'}</button>`,
    onMount: (el, m) => {
      $('#ci-s', el).value = d.station || 'kitchen';
      const pi = $('#ci-p', el); pi.oninput = () => { const n = num(pi.value); pi.value = n ? fmtNum(n) : ''; };
      const getDisc = bindDisc(el);
      if (line) $('#ci-del', el).onclick = () => { st.cart.items = st.cart.items.filter((i) => i !== line); m.close(); renderCart(); };
      $('#ci-ok', el).onclick = () => {
        const name = $('#ci-n', el).value.trim(); const price = num(pi.value);
        if (!name) return toast('Isi nama item', 'warn');
        const upd = { name, unit_price: price, qty: Math.max(1, num($('#ci-q', el).value) || 1), station: $('#ci-s', el).value, note: $('#ci-note', el).value.trim(), disc_pct: getDisc() ?? d.disc_pct ?? 0 };
        if (line) Object.assign(line, upd);
        else st.cart.items.push({ key: uid(), id: null, product_id: null, custom: true, options: [], sent: false, ...upd });
        m.close(); renderCart(); pulseFab();
      };
    },
  });
}
function addLine(p, options, note, qty) {
  const unit = p.price + options.reduce((a, o) => a + o.price, 0);
  const ex = st.cart.items.find((i) => !i.sent && i.product_id === p.id && sig(i.options) === sig(options) && i.note === note);
  if (ex) ex.qty += qty;
  else st.cart.items.push({ key: uid(), id: null, product_id: p.id, name: p.name, unit_price: unit, qty, options, note, sent: false });
  renderCart(); renderGrid();
  pulseFab();
}
function pulseFab() { $('#fab')?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.04)' }, { transform: 'scale(1)' }], { duration: 220 }); }

function totals() {
  const c = st.cart;
  const catOf = (pid) => st.products.find((p) => p.id === pid)?.category_id;
  const t = Pricing.totals({
    items: c.items.map((i) => ({ product_id: i.product_id, category_id: catOf(i.product_id), unit_price: unitOf(i), qty: i.qty })),
    promos: st.promos || [], settings: st.settings, voucher: c.voucher_code && st.voucher ? st.voucher : null,
    manual: c.voucher_code ? {} : { type: c.discount_type, value: c.discount_value }, points: c.points_redeem || 0,
    delivery: c.type === 'delivery' && !c.channel && st.settings.delivery_enabled === '1' ? { fee: +st.settings.delivery_fee || 0, free_min: +st.settings.delivery_free_min || 0 } : null,
  });
  return { ...t, sub: t.subtotal, disc: t.discount, count: c.items.reduce((a, i) => a + i.qty, 0) };
}
// ---------- layar pelanggan (customer display)
const TERMINAL = lsGet('effixia_terminal', '1');
let dispTimer;
function display(state, data = {}) {
  clearTimeout(dispTimer);
  dispTimer = setTimeout(() => api.post('/api/display', { terminal: TERMINAL, state, data }).catch(() => { }), state === 'cart' ? 250 : 0);
}
function displayCart() {
  const c = st.cart; const t = totals();
  if (!c.items.length) return display('idle');
  display('cart', { items: c.items.map((i) => ({ name: i.name, qty: i.qty, opts: optText(i.options), total: unitOf(i) * i.qty })),
    subtotal: t.sub, discount: t.disc + t.promo_discount + t.points_discount, service: t.service, tax: t.tax, total: t.total, customer: c.customer_name, promo: t.promo_name });
}

function renderCart() {
  const c = st.cart; const t = totals(); const s = st.settings;
  const tbl = st.tables.find((x) => x.id === c.table_id);
  const tablesOn = s.tables_enabled === '1';
  const discLabel = c.voucher_code ? `Voucher ${c.voucher_code}` : c.discount_type === 'percent' ? `Diskon ${c.discount_value}%` : c.discount_type === 'amount' ? `Diskon ${rp(c.discount_value)}` : 'Diskon';
  $('#cart').innerHTML = `
    <div class="cart-head">
      <div class="cart-title">
        <button class="btn btn-ghost btn-icon btn-sm cart-close" id="cart-close" aria-label="Tutup keranjang">←</button>
        <h3>${c.id ? `Pesanan ${c.queue_label ? esc(c.queue_label) : '#' + esc(c.code)}` : 'Pesanan Baru'}</h3>
        ${c.id ? '<span class="badge badge-brand">Mode edit</span>' : ''}
        <button class="btn btn-ghost btn-sm" id="cart-clear" ${!c.items.length && !c.id ? 'disabled' : ''}>${c.id ? 'Tutup' : 'Kosongkan'}</button>
      </div>
      <div class="seg full" id="otype">${['dine_in', 'take_away', 'delivery'].map((k) => `<button data-t="${k}" class="${c.type === k ? 'active' : ''}">${ORDER_TYPE_SHORT[k]}</button>`).join('')}</div>
      ${c.type === 'delivery' ? `<div class="seg full" id="ochan">${Object.entries(CHANNEL_LABEL).map(([k, v]) => `<button data-ch="${k}" class="${(c.channel || '') === k ? 'active' : ''}">${v}${k && channelMarkup()[k] ? ` <span class="muted small">+${channelMarkup()[k]}%</span>` : ''}</button>`).join('')}</div>` : ''}
      <div class="cart-meta" style="${tablesOn ? '' : 'grid-template-columns:1fr'}">
        ${tablesOn ? `<button class="meta-btn ${tbl ? 'set' : ''}" id="pick-table" title="Memilih meja otomatis menjadi makan di tempat">🪑<div class="grow"><div class="k">Meja</div><div class="v ellipsis">${tbl ? esc(tbl.name) : 'Pilih meja'}</div></div></button>` : ''}
        <button class="meta-btn ${c.customer_name ? 'set' : ''}" id="pick-cust">👤<div class="grow"><div class="k">Pelanggan</div><div class="v ellipsis">${esc(c.customer_name || 'Tambah nama')}</div></div></button>
      </div>
      ${c.type === 'delivery' && !c.channel ? `<button class="meta-btn ${c.delivery_address ? 'set' : ''}" id="pick-addr" style="width:100%">📍<div class="grow"><div class="k">Alamat antar</div><div class="v ellipsis">${esc(c.delivery_address || 'Isi alamat pengantaran')}</div></div></button>` : ''}
    </div>
    <div class="cart-items">${c.items.length ? c.items.map((i) => `
      <div class="line" data-key="${i.key}">
        <div class="info" data-edit>
          <div class="name">${esc(i.name)}${i.sent ? '<span class="sent-tag">✓ DAPUR</span>' : ''}</div>
          ${i.options.length ? `<div class="opts">${esc(optText(i.options))}</div>` : ''}
          ${i.note ? `<div class="note">“${esc(i.note)}”</div>` : ''}
          <div class="muted small">${i.disc_pct ? `<s>${rp(unitOf({ ...i, disc_pct: 0 }))}</s> <b style="color:var(--ok)">${rp(unitOf(i))} (−${i.disc_pct}%)</b>` : rp(unitOf(i))}${i.custom ? ' · <span class="badge" style="height:18px">custom</span>' : ''}</div>
        </div>
        <div class="col" style="align-items:flex-end;gap:6px">
          <div class="price">${rp(unitOf(i) * i.qty)}</div>
          <div class="qty"><button data-d="-1" aria-label="Kurangi jumlah" ${i.sent ? 'disabled' : ''}>−</button><span>${i.qty}</span><button data-d="1" aria-label="Tambah jumlah" ${i.sent ? 'disabled' : ''}>+</button></div>
        </div>
      </div>`).join('') : `<div class="cart-empty"><div class="ico">🛒</div><div style="font-weight:700;color:var(--ink-2)">Keranjang kosong</div><div class="small">Ketuk menu di kiri untuk menambahkan</div></div>`}
    </div>
    <div class="cart-foot">
      <div class="row">
        <button class="btn btn-sm btn-soft grow" id="disc-btn">🏷️ ${esc(discLabel)}</button>
        <button class="btn btn-sm btn-soft grow" id="note-btn">📝 ${c.note ? 'Catatan ✓' : 'Catatan'}</button>
      </div>
      <div class="sum tnum">
        <div class="r"><span>Subtotal · ${t.count} item</span><span>${rp(t.sub)}</span></div>
        ${t.promo_discount ? `<div class="r disc"><span>🎁 ${esc(t.promo_name)}</span><span>−${rp(t.promo_discount)}</span></div>` : ''}
        ${t.points_discount ? `<div class="r disc"><span>⭐ Tukar ${t.points_redeemed} poin</span><span>−${rp(t.points_discount)}</span></div>` : ''}
        ${t.disc ? `<div class="r disc"><span>Diskon</span><span>−${rp(t.disc)}</span></div>` : ''}
        ${t.service ? `<div class="r"><span>Service ${s.service_percent}%</span><span>${rp(t.service)}</span></div>` : ''}
        ${t.tax ? `<div class="r"><span>${esc(s.tax_label || 'Pajak')} ${s.tax_percent}%</span><span>${rp(t.tax)}</span></div>` : ''}
        ${c.type === 'delivery' && !c.channel && s.delivery_enabled === '1' ? `<div class="r"><span>Ongkir${+s.delivery_free_min ? ` <span class="muted small">(gratis ≥ ${rp(+s.delivery_free_min)})</span>` : ''}</span><span>${t.delivery_fee ? rp(t.delivery_fee) : 'Gratis'}</span></div>` : ''}
        <div class="r total"><span>Total</span><span>${rp(t.total)}</span></div>
      </div>
      <div class="actions">
        ${(tablesOn && c.type === 'dine_in') || c.id ? `<button class="btn" id="save-btn" ${!c.items.length ? 'disabled' : ''}>💾 Simpan Bill</button>
        <button class="btn" id="send-btn" ${!c.items.some((i) => !i.sent) ? 'disabled' : ''}>👨‍🍳 Kirim Dapur</button>` : ''}
        <button class="btn btn-primary pay-btn" id="pay-btn" ${!c.items.length ? 'disabled' : ''}><span>Bayar <span class="kbd" style="color:#fff;border-color:rgba(255,255,255,.4)">F9</span></span><span class="tnum">${rp(t.total)}</span></button>
      </div>
    </div>`;
  const el = $('#cart');
  $('#cart-close', el).onclick = () => el.classList.remove('open');
  $('#cart-clear', el).onclick = async () => {
    if (!c.id && c.items.length && !(await confirmDialog('Kosongkan keranjang?', { ok: 'Kosongkan', danger: true }))) return;
    resetCart();
  };
  $$('#otype button', el).forEach((b) => (b.onclick = () => { c.type = b.dataset.t; if (c.type !== 'dine_in') c.table_id = null; if (c.type !== 'delivery') c.channel = ''; renderCart(); }));
  $$('#ochan button', el).forEach((b) => (b.onclick = () => { c.channel = b.dataset.ch; renderCart(); renderGrid(); }));
  $('#pick-table', el) && ($('#pick-table', el).onclick = pickTable);
  $('#pick-cust', el).onclick = pickCustomer;
  $('#pick-addr', el) && ($('#pick-addr', el).onclick = () => openModal({
    title: '📍 Alamat pengantaran',
    body: `<textarea class="input" id="ad-v" rows="3" placeholder="Jalan, nomor, patokan, RT/RW" autofocus>${esc(c.delivery_address || '')}</textarea>
      ${st.settings.delivery_area ? `<div class="muted small" style="margin-top:8px">Area antar: ${esc(st.settings.delivery_area)}</div>` : ''}`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="ad-ok">Simpan</button>',
    onMount: (m, h) => { $('#ad-ok', m).onclick = () => { c.delivery_address = $('#ad-v', m).value.trim(); h.close(); renderCart(); }; },
  }));
  $('#disc-btn', el).onclick = openDiscount;
  $('#note-btn', el).onclick = openNote;
  $('#save-btn', el) && ($('#save-btn', el).onclick = doSave);
  $('#send-btn', el) && ($('#send-btn', el).onclick = doSend);
  $('#pay-btn', el).onclick = doPay;
  $$('.line', el).forEach((ln) => {
    const item = c.items.find((i) => i.key === ln.dataset.key);
    $$('.qty button', ln).forEach((b) => (b.onclick = () => {
      item.qty += +b.dataset.d;
      if (item.qty <= 0) c.items = c.items.filter((i) => i !== item);
      renderCart(); renderGrid();
    }));
    $('[data-edit]', ln).onclick = () => editLine(item);
  });
  displayCart();
  const fab = $('#fab');
  fab.innerHTML = `<span>🛒 ${t.count} item</span><span class="tnum">${rp(t.total)} →</span>`;
  fab.classList.toggle('hidden', !c.items.length && !c.id);
}

async function editLine(item) {
  if (item.sent) {
    return openModal({
      title: `${esc(item.name)} <span class="sent-tag">✓ DAPUR</span>`,
      body: `<p class="muted" style="margin-top:0">Item ini sudah dikirim ke dapur — jumlah & varian terkunci.</p>${discChips(item.disc_pct || 0)}`,
      foot: '<button class="btn btn-bad" id="sl-void">🗑 Void item</button><div class="grow"></div><button class="btn" data-close>Batal</button><button class="btn btn-primary" id="sl-ok">Terapkan diskon</button>',
      onMount: (el, m) => {
        const getDisc = bindDisc(el);
        $('#sl-ok', el).onclick = () => { const v = getDisc(); if (v != null) item.disc_pct = v; m.close(); renderCart(); toast('Diskon item diterapkan — simpan/bayar untuk mengirim ke server', 'ok'); };
        $('#sl-void', el).onclick = async () => {
          m.close();
          if (!(await confirmDialog(`<b>${esc(item.name)}</b> sudah dikirim ke dapur. Void item ini dari pesanan?`, { title: 'Void item', ok: 'Void item', danger: true }))) return;
          st.cart.items = st.cart.items.filter((i) => i !== item); renderCart(); renderGrid();
          toast('Item di-void. Simpan pesanan untuk menerapkan.', 'warn');
        };
      },
    });
  }
  if (item.custom) return openCustomItem(item);
  const p = st.products.find((x) => x.id === item.product_id);
  if (!p) return;
  openProductModal(p, item);
}

function openProductModal(p, line) {
  const sel = {};
  p.options.forEach((g) => {
    const chosen = line ? line.options.filter((o) => o.group === g.name).map((o) => o.choice) : (g.required && !g.multi ? [g.choices[0]?.name] : []);
    sel[g.name] = new Set(chosen.filter(Boolean));
  });
  let qty = line?.qty || 1;
  const price = () => p.price + p.options.reduce((a, g) => a + g.choices.filter((c) => sel[g.name].has(c.name)).reduce((x, c) => x + (+c.price || 0), 0), 0);
  const m = openModal({
    title: esc(p.name), size: 'wide',
    body: `<div class="row" style="gap:14px;align-items:flex-start">${thumb(p, 84)}<div class="grow"><div class="muted">${esc(p.description || '')}</div><div style="font-weight:800;font-size:18px;margin-top:4px">${rp(p.price)}</div></div></div>
      ${p.options.map((g) => `<div class="opt-group" data-g="${esc(g.name)}">
        <div class="gh">${esc(g.name)} ${g.required ? '<span class="badge badge-bad">Wajib</span>' : '<span class="badge">Opsional</span>'} ${g.multi ? '<span class="muted small">bisa pilih lebih dari 1</span>' : ''}</div>
        <div class="opt-choices">${g.choices.map((c) => `<button class="opt-choice" data-c="${esc(c.name)}">${esc(c.name)}${+c.price ? `<small>${c.price > 0 ? '+' : ''}${fmtNum(c.price)}</small>` : ''}</button>`).join('')}</div></div>`).join('')}
      <div class="field" style="margin-top:14px"><label>Catatan untuk dapur</label><input class="input" id="pm-note" placeholder="Contoh: jangan pakai bawang" value="${esc(line?.note || '')}"></div>
      ${discChips(line?.disc_pct || 0)}`,
    foot: `${line ? '<button class="btn btn-bad btn-icon" id="pm-del" title="Hapus">🗑</button>' : ''}<div class="stepper" style="margin-right:auto"><button id="pm-minus">−</button><span id="pm-qty">${qty}</span><button id="pm-plus">+</button></div>
      <button class="btn btn-primary btn-lg" id="pm-add"></button>`,
    onMount: (el) => {
      const draw = () => {
        $$('.opt-group', el).forEach((ge) => $$('.opt-choice', ge).forEach((b) => b.classList.toggle('on', sel[ge.dataset.g].has(b.dataset.c))));
        $('#pm-qty', el).textContent = qty;
        $('#pm-add', el).textContent = `${line ? 'Simpan' : 'Tambah'} · ${rp(Math.round((price() * (100 - (disc ?? line?.disc_pct ?? 0))) / 100) * qty)}`;
      };
      let disc = null;
      bindDisc(el, (v) => { disc = v; draw(); });
      $$('.opt-group', el).forEach((ge) => {
        const g = p.options.find((x) => x.name === ge.dataset.g);
        $$('.opt-choice', ge).forEach((b) => (b.onclick = () => {
          const s = sel[g.name];
          if (g.multi) s.has(b.dataset.c) ? s.delete(b.dataset.c) : s.add(b.dataset.c);
          else if (s.has(b.dataset.c) && !g.required) s.clear();
          else { s.clear(); s.add(b.dataset.c); }
          draw();
        }));
      });
      $('#pm-minus', el).onclick = () => { qty = Math.max(1, qty - 1); draw(); };
      $('#pm-plus', el).onclick = () => { qty++; draw(); };
      if (line) $('#pm-del', el).onclick = () => { st.cart.items = st.cart.items.filter((i) => i !== line); m.close(); renderCart(); renderGrid(); };
      $('#pm-add', el).onclick = () => {
        const miss = p.options.find((g) => g.required && !sel[g.name].size);
        if (miss) return toast(`Pilih ${miss.name} dulu`, 'warn');
        const options = [];
        p.options.forEach((g) => g.choices.forEach((c) => { if (sel[g.name].has(c.name)) options.push({ group: g.name, choice: c.name, price: +c.price || 0 }); }));
        const note = $('#pm-note', el).value.trim();
        const dp = disc ?? line?.disc_pct ?? 0;
        if (line) { Object.assign(line, { options, note, qty, unit_price: price(), disc_pct: dp }); renderCart(); renderGrid(); }
        else if (dp) { st.cart.items.push({ key: uid(), id: null, product_id: p.id, name: p.name, unit_price: price(), qty, options, note, sent: false, disc_pct: dp }); renderCart(); renderGrid(); pulseFab(); }
        else addLine(p, options, note, qty);
        m.close();
      };
      draw();
    },
  });
}

function pickTable() {
  const busy = new Map();
  st.orders.forEach((o) => { if (o.table_id && o.id !== st.cart.id) busy.set(o.table_id, o); });
  const areas = [...new Set(st.tables.map((t) => t.area || 'Lainnya'))];
  const m = openModal({
    title: 'Pilih Meja', size: 'wide',
    body: areas.map((a) => `<div class="area-title">${esc(a)}</div><div class="tmap">${st.tables.filter((t) => (t.area || 'Lainnya') === a).map((t) => `
      <button class="tcell ${busy.has(t.id) ? 'busy' : ''} ${st.cart.table_id === t.id ? 'ready' : ''}" data-id="${t.id}" style="aspect-ratio:1.6">
        <div class="tname">${esc(t.name)}</div><div class="muted small">${busy.has(t.id) ? '● Terisi · ' + rp(busy.get(t.id).total) : `${t.seats} kursi`}</div></button>`).join('')}</div>`).join(''),
    foot: '<button class="btn" id="tb-none">Tanpa meja</button>',
    onMount: (el) => {
      $$('.tcell', el).forEach((b) => (b.onclick = async () => {
        const id = +b.dataset.id;
        if (busy.has(id) && !st.cart.id && !st.cart.items.length) {
          m.close(); return openOrderDetail(busy.get(id));
        }
        st.cart.table_id = id; st.cart.type = 'dine_in'; m.close(); renderCart();
      }));
      $('#tb-none', el).onclick = () => { st.cart.table_id = null; m.close(); renderCart(); };
    },
  });
}

function pickCustomer() {
  const c = st.cart;
  openModal({
    title: 'Data Pelanggan',
    body: `<div class="col" style="gap:12px">
      <div class="field"><label>Nama</label><input class="input" id="cu-name" value="${esc(c.customer_name)}" placeholder="Nama pelanggan (dipanggil saat pesanan siap)" autofocus></div>
      <div class="field"><label>No. WhatsApp <span class="muted">(opsional — untuk poin & struk digital)</span></label><input class="input" id="cu-phone" inputmode="tel" value="${esc(c.customer_phone)}" placeholder="08xxxxxxxxxx"></div>
      <div id="cu-found"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="cu-ok">Simpan</button>',
    onMount: (el, m) => {
      let t;
      const runLookup = (url, rawVal) => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const list = await api.get(url).catch(() => []);
          const phDigits = $('#cu-phone', el).value.replace(/\D/g, '');
          $('#cu-found', el).innerHTML = list.map((x, i) => { const [tl, tc] = tierOf(x, st.settings); return `<button class="meta-btn set" style="width:100%;margin-bottom:6px;height:auto;padding:8px 10px" data-i="${i}">⭐<div class="grow"><div class="v">${esc(x.name)} · ${esc(x.phone)} <span class="badge ${tc}">${tl}</span></div><div class="k">${x.visits}x kunjungan · <b>${fmtNum(x.points)} poin</b> (≈ ${rp(x.points * +(st.settings.points_value || 0))})${x.balance ? ` · 👛 saldo <b>${rp(x.balance)}</b>` : ''}</div></div></button>`; }).join('')
            + (phDigits.length >= 8 ? '<div class="row wrap" style="gap:6px;margin-top:4px"><button class="btn btn-sm btn-soft" id="cu-topup">👛 Top-up saldo</button>' + (list.length ? '<button class="btn btn-sm btn-soft" id="cu-card">💳 Kirim kartu member</button>' : '') + '</div>' : '');
          if ($('#cu-card', el)) $('#cu-card', el).onclick = async () => {
            try {
              const cd = await api.get('/api/customers/' + encodeURIComponent($('#cu-phone', el).value) + '/card');
              let p = cd.phone; if (p.startsWith('0')) p = '62' + p.slice(1);
              window.open(`https://wa.me/${p}?text=${encodeURIComponent(`Halo ${cd.name}! Ini kartu member ${st.settings.store_name} kamu 💳\nPoin: ${cd.points} · Saldo: ${rp(cd.balance)}\n${cd.url}`)}`, '_blank');
            } catch (x) { toast(x.message, 'bad'); }
          };
          if ($('#cu-topup', el)) $('#cu-topup', el).onclick = () => openTopup($('#cu-phone', el).value, $('#cu-name', el).value);
          $$('#cu-found button[data-i]', el).forEach((b) => (b.onclick = () => { const x = list[+b.dataset.i]; $('#cu-name', el).value = x.name; $('#cu-phone', el).value = x.phone; c.customer = x; $('#cu-found', el).innerHTML = ''; }));
        }, 250);
      };
      $('#cu-name', el).oninput = (e) => runLookup('/api/customers/lookup?q=' + encodeURIComponent(e.target.value), e.target.value);
      $('#cu-phone', el).oninput = (e) => runLookup('/api/customers/lookup?phone=' + encodeURIComponent(e.target.value), e.target.value);
      const ok = () => {
        c.customer_name = $('#cu-name', el).value.trim();
        const ph = $('#cu-phone', el).value.trim();
        if (ph !== c.customer_phone) { if (c.customer?.phone !== ph.replace(/\D/g, '')) c.customer = null; c.points_redeem = 0; }
        c.customer_phone = ph; m.close(); renderCart();
      };
      $('#cu-ok', el).onclick = ok;
      $('#cu-name', el).onkeydown = (e) => e.key === 'Enter' && ok();
    },
  });
}

function openDiscount() {
  const c = st.cart;
  let mode = c.voucher_code ? 'voucher' : c.discount_type || 'percent';
  openModal({
    title: 'Diskon & Voucher',
    body: `<div class="seg full" id="dm" style="margin-bottom:14px"><button data-m="percent">Persen %</button><button data-m="amount">Nominal Rp</button><button data-m="voucher">Voucher</button><button data-m="points">⭐ Poin</button></div>
      <div id="d-body"></div>`,
    foot: '<button class="btn" id="d-clear">Hapus diskon</button><button class="btn btn-primary" id="d-ok">Terapkan</button>',
    onMount: (el, m) => {
      const draw = () => {
        $$('#dm button', el).forEach((b) => b.classList.toggle('active', b.dataset.m === mode));
        const val = mode === c.discount_type ? c.discount_value : '';
        if (mode === 'points') {
          const cu = c.customer; const pv = +(st.settings.points_value || 0);
          $('#d-body', el).innerHTML = !c.customer_phone ? '<div class="empty" style="padding:20px">Pilih pelanggan dengan no. HP dulu (tombol 👤 Pelanggan)</div>'
            : !cu ? '<div class="empty" style="padding:20px">Pelanggan belum terdaftar — poin didapat setelah transaksi pertama</div>'
            : `<div class="card card-pad" style="margin-bottom:10px;background:var(--brand-50);border:0"><b>${esc(cu.name)}</b> punya <b>${fmtNum(cu.points)} poin</b> · 1 poin = ${rp(pv)}</div>
               <input class="input" id="d-val" inputmode="numeric" placeholder="Jumlah poin ditukar" value="${c.points_redeem || ''}" autofocus>
               <div class="quick" style="margin-top:10px">${[10, 50, 100].filter((v) => v <= cu.points).map((v) => `<button data-v="${v}">${v} poin</button>`).join('')}<button data-v="${cu.points}">Semua</button></div>`;
          $$('#d-body .quick button', el).forEach((b) => (b.onclick = () => { $('#d-val', el).value = b.dataset.v; }));
          $('#d-val', el)?.focus();
          return;
        }
        $('#d-body', el).innerHTML = mode === 'voucher'
          ? `<input class="input" id="d-val" placeholder="Masukkan kode voucher" value="${esc(c.voucher_code)}" style="text-transform:uppercase" autofocus>`
          : `<input class="input" id="d-val" inputmode="numeric" placeholder="${mode === 'percent' ? 'Contoh: 10' : 'Contoh: 5000'}" value="${val || ''}" autofocus>
             <div class="quick" style="margin-top:10px">${(mode === 'percent' ? [5, 10, 15, 20, 25, 50] : [2000, 5000, 10000, 20000]).map((v) => `<button data-v="${v}">${mode === 'percent' ? v + '%' : fmtNum(v)}</button>`).join('')}</div>`;
        $$('#d-body .quick button', el).forEach((b) => (b.onclick = () => { $('#d-val', el).value = b.dataset.v; }));
        $('#d-val', el).focus();
      };
      $$('#dm button', el).forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
      $('#d-clear', el).onclick = () => { Object.assign(c, { discount_type: '', discount_value: 0, voucher_code: '', points_redeem: 0 }); st.voucher = null; m.close(); renderCart(); };
      $('#d-ok', el).onclick = async () => {
        const v = ($('#d-val', el)?.value || '').trim();
        if (mode === 'points') {
          const n = num(v);
          if (!c.customer) return m.close();
          if (n > c.customer.points) return toast(`Poin tidak cukup (punya ${c.customer.points})`, 'warn');
          c.points_redeem = n; m.close(); renderCart(); return;
        }
        if (mode === 'voucher') {
          try {
            st.voucher = await api.get('/api/vouchers/' + encodeURIComponent(v.toUpperCase()));
            const sub = totals().sub;
            if (sub < st.voucher.min_spend) toast(`Voucher berlaku min. belanja ${rp(st.voucher.min_spend)}`, 'warn');
            Object.assign(c, { voucher_code: st.voucher.code, discount_type: '', discount_value: 0 });
          } catch (e) { return toast(e.message, 'bad'); }
        } else {
          const n = num(v);
          if (mode === 'percent' && n > 100) return toast('Maksimal 100%', 'warn');
          Object.assign(c, { discount_type: n ? mode : '', discount_value: n, voucher_code: '' }); st.voucher = null;
        }
        m.close(); renderCart();
      };
      draw();
    },
  });
}

function openNote() {
  openModal({
    title: 'Catatan Pesanan',
    body: `<textarea class="input" id="n-val" rows="3" placeholder="Contoh: alergi kacang, antar ke lantai 2" autofocus>${esc(st.cart.note)}</textarea>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="n-ok">Simpan</button>',
    onMount: (el, m) => { $('#n-ok', el).onclick = () => { st.cart.note = $('#n-val', el).value.trim(); m.close(); renderCart(); }; },
  });
}

// ================================================================ SAVE / SEND / PAY
function payload(extra = {}) {
  const c = st.cart;
  return {
    type: c.type, table_id: c.type === 'dine_in' ? c.table_id : null, customer_name: c.customer_name, customer_phone: c.customer_phone, note: c.note,
    discount_type: c.voucher_code ? '' : c.discount_type, discount_value: c.discount_value, voucher_code: c.voucher_code, points_redeem: c.points_redeem || 0,
    channel: c.type === 'delivery' ? c.channel || '' : '', delivery_address: c.type === 'delivery' ? c.delivery_address || '' : '',
    items: c.items.map((i) => (i.custom ? { id: i.id, custom: true, name: i.name, price: i.unit_price, qty: i.qty, note: i.note, station: i.station, disc_pct: i.disc_pct || 0 }
      : { id: i.id, product_id: i.product_id, qty: i.qty, note: i.note, disc_pct: i.disc_pct || 0, options: i.options.map((o) => ({ group: o.group, choice: o.choice })) })),
    ...extra,
  };
}
let busy = false;
async function saveCart(send, { forPay = false } = {}) {
  if (busy) throw new Error('Sedang memproses…');
  busy = true;
  try {
    const c = st.cart;
    if (!c.items.length) throw new Error('Keranjang masih kosong');
    // bayar langsung tidak perlu meja/nama; simpan bill & kirim dapur perlu identitas supaya pesanan bisa ditemukan
    if (!forPay && c.type === 'dine_in' && st.settings.tables_enabled === '1' && !c.table_id && !c.customer_name) throw new Error('Pilih meja atau isi nama pelanggan dulu');
    return await withApproval((ap) => (c.id ? api.put(`/api/orders/${c.id}`, payload({ send, ...ap })) : api.post('/api/orders', payload({ send, ...ap }))));
  } finally { busy = false; }
}
async function doSave() {
  try { const o = await saveCart(false); toast(`Bill ${o.table_name || o.customer_name || '#' + o.code} disimpan`, 'ok'); resetCart(); loadOrders(); $('#cart').classList.remove('open'); }
  catch (e) { if (!e.cancelled) toast(e.offline ? 'Offline: simpan bill butuh koneksi. Gunakan “Bayar” untuk transaksi langsung.' : e.message, 'bad'); }
}
async function doSend() {
  try { const o = await saveCart(true); haptic(20); toast(`Dikirim ke dapur · Antrian ${o.queue_label}`, 'ok'); resetCart(); loadOrders(); $('#cart').classList.remove('open'); }
  catch (e) { if (!e.cancelled) toast(e.offline ? 'Offline: kirim dapur butuh koneksi. Gunakan “Bayar” untuk transaksi langsung.' : e.message, 'bad'); }
}
async function doPay() {
  if (!st.cart.items.length) return;
  try {
    const o = await saveCart(false, { forPay: true });
    Object.assign(st.cart, { id: o.id, code: o.code, queue_label: o.queue_label });
    st.cart.items = o.items.map(mapItem);
    renderCart();
    openPayment(o);
  } catch (e) {
    if (e.offline && !st.cart.id) return openPayment(offlineOrder());
    if (e.cancelled) return;
    toast(e.offline ? 'Offline: pesanan yang sudah tersimpan baru bisa dibayar setelah online' : e.message, 'bad');
  }
}
/** pesanan sementara saat server tidak terjangkau — dibayar lokal, disinkron nanti */
function offlineOrder() {
  const t = totals(); const c = st.cart;
  const ts = new Date(); const z = (n) => String(n).padStart(2, '0');
  const now = `${ts.getFullYear()}-${z(ts.getMonth() + 1)}-${z(ts.getDate())} ${z(ts.getHours())}:${z(ts.getMinutes())}:${z(ts.getSeconds())}`;
  const ref = 'off-' + Date.now().toString(36) + '-' + uid();
  return {
    id: null, offline: true, client_ref: ref, code: 'OFF-' + ref.slice(-5).toUpperCase(), queue_label: null, type: c.type,
    table_name: st.tables.find((x) => x.id === c.table_id)?.name || null, customer_name: c.customer_name, customer_phone: c.customer_phone,
    subtotal: t.sub, discount: t.disc, promo_discount: t.promo_discount, promo_name: t.promo_name, points_discount: t.points_discount, points_redeemed: t.points_redeemed,
    service: t.service, tax: t.tax, total: t.total, voucher_code: c.voucher_code, created_at: now,
    staff_name: st.staff.name, payment_status: 'unpaid', payments: [],
    items: c.items.map((i) => ({ ...i, subtotal: unitOf(i) * i.qty })), body: payload({ send: true }),
  };
}
function renderQueuePill() {
  const n = OfflineQueue.list().length; const b = $('#q-pill');
  if (!b) return;
  b.classList.toggle('hidden', !n);
  b.innerHTML = `☁️ ${n} <span class="lbl">belum sinkron</span>`;
  b.style.color = 'var(--warn)';
}
async function syncOffline() {
  if (!OfflineQueue.list().length) return;
  const r = await OfflineQueue.sync();
  if (r.synced) { toast(`☁️ ${r.synced} transaksi offline tersinkron`, 'ok'); loadOrders(); loadShift(); }
  renderQueuePill();
}

function openPayment(o, after) {
  let method = 'Tunai'; const lines = []; let saldoBal = 0;
  const paidSoFar = () => lines.reduce((a, b) => a + b.amount, 0);
  let tip = 0;
  const tipOn = st.settings.tip_enabled === '1' && !o.offline;
  const remaining = () => Math.max(0, o.total + tip - paidSoFar());
  const suggestions = (n) => {
    const out = new Set([n]);
    [1000, 5000, 10000, 20000, 50000, 100000].forEach((d) => { const v = Math.ceil(n / d) * d; if (v > n) out.add(v); });
    [50000, 100000, 200000].forEach((v) => { if (v > n) out.add(v); });
    return [...out].sort((a, b) => a - b).slice(0, 8);
  };
  const m = openModal({
    title: `Pembayaran ${o.queue_label ? '· ' + esc(o.queue_label) : ''}`, size: 'wide',
    body: `<div class="pay-total"><div class="muted">Total tagihan</div><div class="amt tnum">${rp(o.total)}</div><div id="p-remain" class="muted"></div></div>
      ${tipOn ? `<div class="row wrap" id="p-tip" style="justify-content:center;gap:6px;margin:-6px 0 12px"><span class="muted small">Tip:</span>${[0, 5, 10, 15].map((v) => `<button class="chip ${v ? '' : 'active'}" data-tp="${v}" style="height:30px">${v ? v + '%' : 'Tanpa'}</button>`).join('')}<button class="chip" data-tp="c" style="height:30px">Nominal</button></div>` : ''}
      <div class="paylines" id="p-lines" style="margin-bottom:12px"></div>
      <div class="label" style="margin-bottom:8px">Metode pembayaran</div>
      <div class="methods" id="p-methods">${PAYMENT_METHODS.map((x) => `<button class="method" data-m="${x.id}">${x.icon} ${x.id}</button>`).join('')}</div>
      <div id="p-dyn" style="margin-top:16px"></div>`,
    foot: `<button class="btn" id="p-split">＋ Split bayar</button><div class="grow"></div><button class="btn" data-close>Batal</button><button class="btn btn-ok btn-lg" id="p-go">Selesaikan</button>`,
    onMount: (el) => {
      const amountVal = () => num($('#p-amt', el)?.value);
      const update = () => {
        const rem = remaining(); const amt = amountVal();
        const box = $('#p-change', el);
        const ok = method === 'Tunai' ? amt >= rem : amt > 0 && amt <= rem && (method !== 'Saldo' || amt <= saldoBal);
        if (box) {
          const diff = amt - rem;
          box.className = 'change-box ' + (diff < 0 ? 'short' : '');
          box.innerHTML = method === 'Tunai'
            ? (diff >= 0 ? `<span>Kembalian</span><span class="tnum">${rp(diff)}</span>` : `<span>Kurang</span><span class="tnum">${rp(-diff)}</span>`)
            : (amt < rem ? `<span>Sisa setelah ini</span><span class="tnum">${rp(rem - amt)}</span>` : `<span>Lunas</span><span>✓</span>`);
        }
        $('#p-go', el).disabled = !(ok && amt >= rem) && !(rem === 0);
        $('#p-go', el).textContent = rem > 0 ? `Bayar ${rp(rem)}` : 'Selesaikan';
        $('#p-split', el).disabled = !(amt > 0 && amt < rem);
      };
      const draw = () => {
        const rem = remaining();
        $('#p-remain', el).textContent = lines.length ? `Sudah dibayar ${rp(paidSoFar())} · Sisa ${rp(rem)}` : '';
        $('#p-lines', el).innerHTML = lines.map((l, i) => `<div class="payline"><span>${esc(l.method)} ${l.ref ? `<span class="muted small">· ${esc(l.ref)}</span>` : ''}</span><span class="row tnum">${rp(l.amount)}<button class="btn btn-ghost btn-sm btn-icon" data-rm="${i}">✕</button></span></div>`).join('');
        $$('[data-rm]', el).forEach((b) => (b.onclick = () => { lines.splice(+b.dataset.rm, 1); draw(); }));
        $$('.method', el).forEach((b) => b.classList.toggle('on', b.dataset.m === method));
        $('#p-dyn', el).innerHTML = method === 'Tunai'
          ? `<div class="label" style="margin-bottom:6px">Uang diterima</div>
             <input class="input cash-input tnum" id="p-amt" inputmode="numeric" value="${fmtNum(rem)}" autofocus>
             <div class="quick" style="margin-top:10px">${suggestions(rem).map((v, i) => `<button data-v="${v}">${i === 0 ? 'Uang pas' : fmtNum(v)}</button>`).join('')}</div>
             <div class="change-box" id="p-change" style="margin-top:12px"></div>`
          : `<div class="grid-2"><div class="field"><label>Nominal${method === 'Saldo' ? ` <span class="muted">(saldo ${rp(saldoBal)})</span>` : ''}</label><input class="input tnum" id="p-amt" inputmode="numeric" value="${fmtNum(method === 'Saldo' ? Math.min(saldoBal, rem) : rem)}"></div>
             <div class="field"><label>No. referensi / approval <span class="muted">(opsional)</span></label><input class="input" id="p-ref" placeholder="mis. 123456"></div></div>
             ${method === 'QRIS' ? (st.settings.qris_image ? `<div class="qris-box"><img src="${esc(st.settings.qris_image)}" alt="QRIS"><div class="muted small">Minta pelanggan scan QRIS (juga tampil di layar pelanggan), konfirmasi setelah dana masuk.</div></div>`
               : '<div class="muted small" style="margin-top:10px">💡 Upload gambar QRIS toko di Back Office › Pengaturan agar tampil di sini & di layar pelanggan.</div>') : ''}
             <div class="change-box" id="p-change" style="margin-top:12px"></div>`;
        const inp = $('#p-amt', el);
        inp.oninput = () => { const n = num(inp.value); inp.value = n ? fmtNum(n) : ''; update(); };
        inp.onfocus = () => inp.select();
        inp.onkeydown = (e) => { if (e.key === 'Enter' && !$('#p-go', el).disabled) $('#p-go', el).click(); };
        $$('#p-dyn .quick button', el).forEach((b) => (b.onclick = () => { inp.value = fmtNum(+b.dataset.v); update(); }));
        display('payment', { total: o.total, method, subtotal: o.subtotal, items: [], paid: paidSoFar() });
        setTimeout(() => inp.focus(), 20);
        update();
      };
      $$('.method', el).forEach((b) => (b.onclick = () => { method = b.dataset.m; draw(); }));
      $$('#p-tip [data-tp]', el).forEach((b) => (b.onclick = async () => {
        if (b.dataset.tp === 'c') { const v = await confirmDialog('Masukkan nominal tip', { title: 'Tip', ok: 'Simpan', input: 'mis. 5000' }); if (v === false) return; tip = Math.max(0, num(v)); }
        else tip = Math.round((o.total * +b.dataset.tp) / 100 / 500) * 500;
        $$('#p-tip [data-tp]', el).forEach((x) => x.classList.toggle('active', x === b));
        $('#p-remain', el).textContent = tip ? `+ tip ${rp(tip)} · dibayar ${rp(o.total + tip)}` : '';
        draw(); if (tip) $('#p-remain', el).textContent = `+ tip ${rp(tip)} · total dibayar ${rp(o.total + tip)}`;
      }));
      // saldo member: tampilkan metode "Saldo" bila pelanggan punya saldo
      if (o.customer_phone && !o.offline) api.get('/api/customers/lookup?phone=' + encodeURIComponent(o.customer_phone)).then((l) => {
        const cu = l.find((x) => x.phone === o.customer_phone.replace(/\D/g, ''));
        if (!cu || !(cu.balance > 0) || !$('#p-methods', el)) return;
        saldoBal = cu.balance;
        const b = document.createElement('button'); b.className = 'method'; b.dataset.m = 'Saldo';
        b.innerHTML = `👛 Saldo <span class="muted small">${rp(cu.balance)}</span>`;
        b.onclick = () => { method = 'Saldo'; draw(); };
        $('#p-methods', el).prepend(b);
      }).catch(() => { });
      $('#p-split', el).onclick = () => {
        const amt = amountVal();
        if (!(amt > 0 && amt < remaining())) return;
        lines.push({ method, amount: amt, ref: $('#p-ref', el)?.value || '' });
        method = method === 'Tunai' ? 'QRIS' : 'Tunai'; draw();
      };
      $('#p-go', el).onclick = async () => {
        const rem = remaining();
        const pays = [...lines];
        if (rem > 0) pays.push({ method, amount: amountVal(), ref: $('#p-ref', el)?.value || '' });
        $('#p-go', el).disabled = true;
        if (o.offline) {
          const paidAmt = pays.reduce((a, b) => a + b.amount, 0);
          OfflineQueue.add({ client_ref: o.client_ref, created_at: o.created_at, total: o.total, body: { ...o.body, client_ref: o.client_ref, payments: pays } });
          const done = { ...o, payments: pays, paid_amount: paidAmt, change_amount: paidAmt - o.total, payment_status: 'paid', paid_at: o.created_at, payment_method: [...new Set(pays.map((p) => p.method))].join(' + ') };
          m.close(); resetCart(); $('#cart').classList.remove('open');
          toast('Tersimpan offline — akan disinkron otomatis saat online', 'warn');
          showSuccess(done);
          return;
        }
        try {
          const paid = await api.post(`/api/orders/${o.id}/pay`, { payments: pays, tip });
          m.close();
          if (st.cart.id === o.id) resetCart();
          $('#cart').classList.remove('open');
          loadOrders(); loadShift();
          showSuccess(paid);
          after?.(paid);
          display('thanks', { total: paid.total, change: paid.change_amount, queue_label: paid.queue_label, customer: paid.customer_name, points_earned: paid.points_earned, method: paid.payment_method });
        } catch (e) { toast(e.message, 'bad'); $('#p-go', el).disabled = false; }
      };
      draw();
    },
  });
}

function waText(o) {
  const s = st.settings;
  const L = [`*${s.store_name}*`, `Struk #${o.code}${o.queue_label ? ' · Antrian ' + o.queue_label : ''}`, fmtDateTime(o.paid_at || o.created_at), ''];
  o.items.forEach((i) => L.push(`${i.qty}x ${i.name}${i.options.length ? ' (' + optText(i.options) + ')' : ''} — ${rp(i.subtotal)}`));
  L.push('', `Subtotal: ${rp(o.subtotal)}`);
  if (o.discount) L.push(`Diskon: -${rp(o.discount)}`);
  if (o.service) L.push(`Service: ${rp(o.service)}`);
  if (o.tax) L.push(`${s.tax_label || 'Pajak'}: ${rp(o.tax)}`);
  L.push(`*Total: ${rp(o.total)}*`);
  (o.payments || []).forEach((p) => L.push(`${p.method}: ${rp(p.amount)}`));
  if (o.change_amount) L.push(`Kembali: ${rp(o.change_amount)}`);
  if (o.tip) L.push(`Tip: ${rp(o.tip)}`);
  if (o.delivery_fee) L.splice(L.indexOf(`*Total: ${rp(o.total)}*`), 0, `Ongkir: ${rp(o.delivery_fee)}`);
  if (o.code && !o.offline && o.payment_status === 'paid') L.push('', `🧾 Struk digital: ${PUBLIC_BASE}/r/${o.code}`);
  L.push('', s.receipt_footer || 'Terima kasih!');
  return L.join('\n');
}
function waLink(o) {
  let p = (o.customer_phone || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  return `https://wa.me/${p}?text=${encodeURIComponent(waText(o))}`;
}

function showSuccess(o) {
  chime('ready');
  openModal({
    body: `<div class="center" style="padding-top:20px">
      <div class="success-ico">✓</div>
      <h2>Pembayaran Berhasil</h2>
      <div class="muted" style="margin-top:4px">${esc(o.payment_method)} · ${rp(o.total)}</div>
      ${o.change_amount ? `<div class="change-box" style="margin-top:16px"><span>Kembalian</span><span class="tnum" style="font-size:26px">${rp(o.change_amount)}</span></div>` : ''}
      ${o.queue_label ? `<div class="queue-ticket"><div class="muted small">NOMOR ANTRIAN</div><div class="n">${esc(o.queue_label)}</div><div class="muted small">${esc(o.customer_name || ORDER_TYPE[o.type])}</div></div>` : ''}
    </div>`,
    foot: `<button class="btn" id="s-print">🖨 Cetak Struk</button>${o.customer_phone ? '<a class="btn" id="s-wa" target="_blank">💬 WhatsApp</a>' : ''}<button class="btn btn-primary" data-close autofocus>Transaksi Baru</button>`,
    onMount: (el) => {
      $('#s-print', el).onclick = () => printReceipt(o, st.settings, { copy: o.offline ? 'OFFLINE — belum tersinkron' : '' });
      if ($('#s-wa', el)) $('#s-wa', el).href = waLink(o);
    },
  });
}

// ================================================================ ORDERS BOARD
const FILTERS = [
  ['all', 'Semua', () => true],
  ['pending', 'Perlu konfirmasi', (o) => o.status === 'pending'],
  ['unpaid', 'Belum bayar', (o) => o.payment_status === 'unpaid' && o.status !== 'pending'],
  ['kitchen', 'Di dapur', (o) => ['queued', 'preparing'].includes(o.kitchen_status)],
  ['ready', 'Siap', (o) => o.kitchen_status === 'ready'],
];
function renderOrders() {
  const el = $('#v-orders');
  if (!$('.board', el)) {
    el.innerHTML = `<div class="board"><div class="board-head">
      <div class="seg" id="of"></div><div class="grow"></div>
      <input class="input" id="oq" style="max-width:220px;height:36px" placeholder="Cari nama / no. antrian">
      <a class="btn btn-sm" href="/kitchen/" target="_blank">👨‍🍳 Layar Dapur</a>
      <a class="btn btn-sm" href="/queue/" target="_blank">📺 Layar Antrian</a>
    </div><div class="board-body"><div class="ocards" id="ocards"></div></div></div>`;
    $('#oq', el).oninput = (e) => { st.orderQuery = e.target.value.toLowerCase(); renderOrders(); };
  }
  $('#of', el).innerHTML = FILTERS.map(([k, label, fn]) => {
    const n = st.orders.filter(fn).length;
    return `<button data-f="${k}" class="${st.orderFilter === k ? 'active' : ''}">${label} <span class="muted">${n}</span></button>`;
  }).join('');
  $$('#of button', el).forEach((b) => (b.onclick = () => { st.orderFilter = b.dataset.f; renderOrders(); }));
  const fn = FILTERS.find((f) => f[0] === st.orderFilter)[2];
  const q = st.orderQuery;
  const list = st.orders.filter(fn).filter((o) => !q || [o.queue_label, o.code, o.customer_name, o.table_name].some((x) => (x || '').toLowerCase().includes(q)));
  $('#ocards', el).innerHTML = list.length ? list.map(orderCard).join('') : `<div class="empty" style="grid-column:1/-1"><div class="ico">📭</div>Tidak ada pesanan di sini</div>`;
  $$('.ocard', el).forEach((c) => (c.onclick = () => openOrderDetail(st.orders.find((o) => o.id === +c.dataset.id))));
}
function orderCard(o) {
  const [kl, kc] = KITCHEN[o.kitchen_status] || ['', ''];
  const unsent = o.items.some((i) => !i.sent);
  return `<div class="ocard ${o.status === 'pending' ? 'pending' : ''}" data-id="${o.id}">
    <div class="row between"><div class="qno">${esc(o.queue_label || '#' + o.code)}</div>
      ${o.status === 'pending' ? '<span class="badge badge-warn">⏳ Menunggu konfirmasi</span>' : `<span class="badge ${kc}">${kl}</span>`}</div>
    <div class="row wrap" style="gap:6px">
      <span class="badge">${ORDER_TYPE_SHORT[o.type]}</span>
      ${o.table_name ? `<span class="badge badge-brand">🪑 ${esc(o.table_name)}</span>` : ''}
      ${o.source === 'self' ? '<span class="badge badge-info">📱 Self-order</span>' : o.source === 'kiosk' ? '<span class="badge badge-info">🖥 Kiosk</span>' : ''}
      ${o.channel ? `<span class="badge badge-warn">🛵 ${esc(CHANNEL_LABEL[o.channel] || o.channel)}</span>` : ''}
      ${o.type === 'delivery' && !o.channel ? `<span class="badge badge-warn">🛵 ${o.delivery_status === 'on_the_way' ? 'Sedang diantar' : o.delivery_status === 'delivered' ? 'Sampai' : 'Antar toko'}</span>` : ''}
      ${o.pickup_at ? `<span class="badge badge-info">⏰ Ambil ${esc(o.pickup_at)}</span>` : ''}
      ${o.payment_status === 'paid' ? '<span class="badge badge-ok">Lunas</span>' : '<span class="badge badge-bad">Belum bayar</span>'}
      ${unsent && o.status !== 'pending' ? '<span class="badge badge-warn">Item belum dikirim</span>' : ''}
    </div>
    <div class="items-preview">${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</div>
    <div class="row between"><span class="muted small">⏱ ${ago(o.created_at)}${o.customer_name ? ' · ' + esc(o.customer_name) : ''}</span><b class="tnum">${rp(o.total)}</b></div>
  </div>`;
}

function openOrderDetail(o) {
  if (!o) return;
  const [kl, kc] = KITCHEN[o.kitchen_status] || ['', ''];
  const unpaid = o.payment_status === 'unpaid' && o.status !== 'cancelled';
  const unsent = o.items.some((i) => !i.sent);
  const btn = (id, label, cls = '') => `<button class="btn ${cls}" id="${id}">${label}</button>`;
  const actions = [];
  if (o.status === 'pending') actions.push(btn('od-reject', 'Tolak', 'btn-bad'), btn('od-accept', '✓ Terima & Kirim Dapur', 'btn-ok'));
  else {
    if (o.type === 'delivery' && !o.channel && o.status !== 'cancelled') {
      if (!o.delivery_status) actions.push(btn('od-otw', '🛵 Mulai antar'));
      else if (o.delivery_status === 'on_the_way') actions.push(btn('od-dlv', '✓ Sudah sampai', 'btn-ok'));
    }
    if (o.kitchen_status === 'ready' && o.type !== 'delivery') actions.push(btn('od-call', '📣 Panggil'), btn('od-served', '✓ Sudah disajikan'));
    if (unpaid && unsent) actions.push(btn('od-send', '👨‍🍳 Kirim Dapur'));
    if (unpaid) actions.push(btn('od-edit', '✏️ Edit / Tambah'), btn('od-pay', `💳 Bayar ${rp(o.total)}`, 'btn-primary'));
  }
  const m = openModal({
    title: `${esc(o.queue_label || '#' + o.code)} <span class="badge ${kc}" style="vertical-align:middle">${kl}</span>`, size: 'wide',
    body: `<div class="row wrap" style="gap:6px;margin-bottom:12px">
        <span class="badge">${ORDER_TYPE[o.type]}</span>${o.table_name ? `<span class="badge badge-brand">🪑 ${esc(o.table_name)}</span>` : ''}
        ${o.source === 'self' ? '<span class="badge badge-info">📱 Self-order</span>' : ''}
        <span class="badge ${o.payment_status === 'paid' ? 'badge-ok' : o.payment_status === 'refunded' ? 'badge-warn' : 'badge-bad'}">${{ paid: 'Lunas', unpaid: 'Belum bayar', refunded: 'Refund' }[o.payment_status]}</span>
        ${o.status === 'cancelled' ? '<span class="badge badge-bad">Dibatalkan</span>' : ''}
      </div>
      <div class="grid-2 small" style="margin-bottom:12px">
        <div><span class="muted">Pelanggan</span><br><b>${esc(o.customer_name || '-')}</b> ${o.customer_phone ? `<span class="muted">${esc(o.customer_phone)}</span>` : ''}</div>
        <div><span class="muted">Dibuat</span><br><b>${fmtDateTime(o.created_at)}</b> <span class="muted">oleh ${esc(o.staff_name || (o.source === 'self' ? 'pelanggan' : '-'))}</span></div>
        ${o.paid_at ? `<div><span class="muted">Dibayar</span><br><b>${fmtDateTime(o.paid_at)}</b> · ${esc(o.payment_method)}</div>` : ''}
        ${o.note ? `<div><span class="muted">Catatan</span><br><b>${esc(o.note)}</b></div>` : ''}
        ${o.cancel_reason ? `<div><span class="muted">Alasan batal</span><br><b>${esc(o.cancel_reason)}</b></div>` : ''}
      </div>
      <div class="card card-pad detail-items">${o.items.map((i) => `<div class="di"><b style="min-width:28px">${i.qty}×</b><div class="grow"><b>${esc(i.name)}</b>${i.sent ? '' : ' <span class="badge badge-warn">belum dikirim</span>'}
        ${i.options.length ? `<div class="muted small">${esc(optText(i.options))}</div>` : ''}${i.note ? `<div class="small" style="color:var(--warn)">“${esc(i.note)}”</div>` : ''}</div><b class="tnum">${rp(i.subtotal)}</b></div>`).join('')}</div>
      <div class="sum tnum" style="margin-top:12px">
        <div class="r"><span>Subtotal</span><span>${rp(o.subtotal)}</span></div>
        ${o.discount ? `<div class="r disc"><span>Diskon ${o.voucher_code ? '(' + esc(o.voucher_code) + ')' : ''}</span><span>−${rp(o.discount)}</span></div>` : ''}
        ${o.service ? `<div class="r"><span>Service</span><span>${rp(o.service)}</span></div>` : ''}
        ${o.tax ? `<div class="r"><span>${esc(st.settings.tax_label || 'Pajak')}</span><span>${rp(o.tax)}</span></div>` : ''}
        <div class="r total"><span>Total</span><span>${rp(o.total)}</span></div>
        ${(o.payments || []).map((p) => `<div class="r"><span>${esc(p.method)}</span><span>${rp(p.amount)}</span></div>`).join('')}
        ${o.change_amount ? `<div class="r"><span>Kembalian</span><span>${rp(o.change_amount)}</span></div>` : ''}
      </div>`,
    foot: `<button class="btn btn-ghost" id="od-print">🖨 ${o.payment_status === 'paid' ? 'Struk' : 'Cetak Bill'}</button>
      ${unpaid && o.status !== 'pending' ? '<button class="btn btn-ghost" id="od-cancel" style="color:var(--bad)">Batalkan</button>' : ''}
      ${unpaid && o.status !== 'pending' ? '<button class="btn btn-ghost" id="od-more">⋯ Split / Meja / Gabung</button>' : ''}
      ${o.payment_status === 'paid' ? '<button class="btn btn-ghost" id="od-refund" style="color:var(--bad)">Refund</button>' : ''}
      ${o.payment_status === 'paid' && o.customer_phone ? `<a class="btn btn-ghost" target="_blank" href="${waLink(o)}">💬 WA</a>` : ''}
      ${o.payment_status === 'paid' ? '<button class="btn btn-ghost" id="od-digital">🔗 Struk digital</button>' : ''}
      <div class="grow"></div>${actions.join('')}`,
    onMount: (el) => {
      const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'ok'); m.close(); loadOrders(); if (st.view === 'history') renderHistory(true); } catch (e) { if (!e.cancelled) toast(e.message, 'bad'); } };
      const on = (id, fn) => { const b = $('#' + id, el); if (b) b.onclick = fn; };
      on('od-print', () => printReceipt(o, st.settings, { copy: o.payment_status === 'paid' ? 'SALINAN' : '' }));
      on('od-accept', () => act(() => api.post(`/api/orders/${o.id}/accept`), 'Pesanan diterima & dikirim ke dapur'));
      on('od-reject', async () => { const r = await confirmDialog('Tolak pesanan ini? Pelanggan akan melihat status dibatalkan.', { ok: 'Tolak pesanan', danger: true, input: 'Alasan (mis. menu habis)' }); if (r !== false) act(() => api.post(`/api/orders/${o.id}/cancel`, { reason: r || 'Ditolak kasir' }), 'Pesanan ditolak'); });
      on('od-send', () => act(() => api.post(`/api/orders/${o.id}/send`), 'Dikirim ke dapur'));
      on('od-call', () => act(() => api.post(`/api/orders/${o.id}/call`), `Memanggil ${o.queue_label}`));
      on('od-served', () => act(() => api.post(`/api/orders/${o.id}/kitchen`, { status: 'served' }), 'Ditandai selesai disajikan'));
      on('od-pay', () => { m.close(); openPayment(o); });
      on('od-edit', () => { m.close(); loadOrderToCart(o); });
      on('od-more', () => { m.close(); orderTools(o); });
      on('od-otw', () => act(() => api.post(`/api/orders/${o.id}/delivery`, { status: 'on_the_way' }), 'Pelanggan diberi tahu: sedang diantar'));
      on('od-dlv', () => act(() => api.post(`/api/orders/${o.id}/delivery`, { status: 'delivered' }), 'Pesanan sudah sampai'));
      on('od-digital', () => window.open(`/r/${o.code}`, '_blank'));
      on('od-cancel', async () => { const r = await confirmDialog('Batalkan pesanan ini? Stok akan dikembalikan.', { ok: 'Batalkan pesanan', danger: true, input: 'Alasan pembatalan' }); if (r !== false) act(() => withApproval((ap) => api.post(`/api/orders/${o.id}/cancel`, { reason: r, ...ap })), 'Pesanan dibatalkan'); });
      on('od-refund', async () => { const r = await confirmDialog(`Refund ${rp(o.total)}? Transaksi akan dikeluarkan dari laporan penjualan.`, { ok: 'Proses refund', danger: true, input: 'Alasan refund' }); if (r !== false) act(() => withApproval((ap) => api.post(`/api/orders/${o.id}/refund`, { reason: r, ...ap })), 'Refund diproses'); });
    },
  });
}

async function loadOrderToCart(o) {
  if (st.cart.items.length && !st.cart.id) {
    const ok = await confirmDialog('Keranjang saat ini belum disimpan. Ganti dengan pesanan yang dipilih?', { title: 'Ganti keranjang?', ok: 'Ya, ganti', danger: true });
    if (!ok) return;
  }
  st.cart = {
    id: o.id, code: o.code, queue_label: o.queue_label, status: o.status, type: o.type, table_id: o.table_id,
    customer_name: o.customer_name, customer_phone: o.customer_phone, note: o.note,
    discount_type: o.discount_type === 'voucher' ? '' : o.discount_type, discount_value: o.discount_value, voucher_code: o.voucher_code, points_redeem: o.points_redeemed || 0,
    channel: o.channel || '', delivery_address: o.delivery_address || '', items: o.items.map(mapItem),
  };
  st.voucher = o.voucher_code ? await api.get('/api/vouchers/' + o.voucher_code).catch(() => null) : null;
  if (o.customer_phone) st.cart.customer = (await api.get('/api/customers/lookup?phone=' + encodeURIComponent(o.customer_phone)).catch(() => []))[0] || null;
  setView('sell'); renderCart(); renderGrid();
  if (innerWidth <= 860) $('#cart').classList.add('open');
}

// ================================================================ TABLES MAP
function renderTables() {
  const el = $('#v-tables');
  const byTable = new Map();
  st.orders.forEach((o) => { if (o.table_id && o.status !== 'cancelled') { if (!byTable.has(o.table_id)) byTable.set(o.table_id, []); byTable.get(o.table_id).push(o); } });
  const areas = [...new Set(st.tables.map((t) => t.area || 'Lainnya'))];
  const free = st.tables.filter((t) => !byTable.has(t.id)).length;
  el.innerHTML = `<div class="board"><div class="board-head"><h3>Denah Meja</h3>
    <span class="badge badge-ok">${free} kosong</span><span class="badge badge-brand">${st.tables.length - free} terisi</span>
    <div class="grow"></div><span class="muted small">Ketuk meja kosong untuk mulai pesanan baru</span></div>
    <div class="board-body">${areas.map((a) => `<div class="area-title">${esc(a)}</div><div class="tmap">${st.tables.filter((t) => (t.area || 'Lainnya') === a).map((t) => {
      const os = byTable.get(t.id) || [];
      const total = os.reduce((x, o) => x + (o.payment_status === 'unpaid' ? o.total : 0), 0);
      const ready = os.some((o) => o.kitchen_status === 'ready');
      const allPaid = os.length && os.every((o) => o.payment_status === 'paid');
      const cls = !os.length ? '' : ready ? 'ready' : 'busy';
      return `<button class="tcell ${cls}" data-id="${t.id}">
        <div class="row between"><span class="tname">${esc(t.name)}</span><span class="muted small">👥 ${t.seats}</span></div>
        ${os.length ? `<div><div style="font-weight:800" class="tnum">${allPaid ? 'Lunas' : rp(total)}</div><div class="muted small">⏱ ${ago(os[os.length - 1].created_at)}${ready ? ' · <b style="color:var(--ok)">Siap antar</b>' : ''}</div></div>`
        : '<div class="muted small">Kosong</div>'}
      </button>`;
    }).join('')}</div>`).join('') || '<div class="empty">Belum ada meja. Tambahkan di Back Office.</div>'}</div></div>`;
  $$('.tcell', el).forEach((b) => (b.onclick = () => {
    const id = +b.dataset.id; const os = byTable.get(id) || [];
    if (os.length === 1) return openOrderDetail(os[0]);
    if (os.length > 1) {
      return openModal({ title: 'Pilih pesanan', size: 'wide', body: `<div class="ocards">${os.map(orderCard).join('')}</div>`,
        onMount: (el2, m) => $$('.ocard', el2).forEach((c) => (c.onclick = () => { m.close(); openOrderDetail(os.find((o) => o.id === +c.dataset.id)); })) });
    }
    if (st.cart.items.length && !st.cart.id) { st.cart.table_id = id; st.cart.type = 'dine_in'; }
    else { resetCart(); st.cart.table_id = id; st.cart.type = 'dine_in'; }
    setView('sell'); renderCart();
    toast(`Pesanan baru untuk ${st.tables.find((t) => t.id === id).name}`);
  }));
}

// ================================================================ HISTORY
async function renderHistory(reload = true) {
  const el = $('#v-history');
  if (!$('.board', el)) {
    el.innerHTML = `<div class="board"><div class="board-head"><h3>Riwayat Transaksi</h3>
      <input type="date" class="input" id="h-date" style="width:auto;height:36px"><div class="grow"></div><div id="h-sum" class="row" style="gap:16px"></div></div>
      <div class="board-body"><div class="card tbl-wrap" id="h-list"></div></div></div>`;
    $('#h-date', el).value = st.historyDate;
    $('#h-date', el).onchange = (e) => { st.historyDate = e.target.value; renderHistory(); };
  }
  if (reload) { $('#h-list', el).innerHTML = '<div class="empty"><div class="spinner" style="margin:auto"></div></div>'; st.history = await api.get('/api/orders?scope=history&date=' + st.historyDate).catch(() => []); }
  const paid = st.history.filter((o) => o.payment_status === 'paid');
  $('#h-sum', el).innerHTML = `<div><span class="muted small">Transaksi</span> <b>${paid.length}</b></div><div><span class="muted small">Penjualan</span> <b class="tnum">${rp(paid.reduce((a, o) => a + o.total, 0))}</b></div>`;
  $('#h-list', el).innerHTML = st.history.length ? `<table class="tbl"><thead><tr><th>Waktu</th><th>No.</th><th>Antrian</th><th>Pelanggan / Meja</th><th>Metode</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>
    ${st.history.map((o) => `<tr data-id="${o.id}" style="cursor:pointer"><td>${fmtTime(o.paid_at || o.closed_at)}</td><td><b>${esc(o.code)}</b></td><td>${esc(o.queue_label || '-')}</td>
    <td>${esc(o.customer_name || '-')}${o.table_name ? ` <span class="muted">· ${esc(o.table_name)}</span>` : ''}</td><td>${esc(o.payment_method || '-')}</td>
    <td>${o.payment_status === 'paid' ? '<span class="badge badge-ok">Lunas</span>' : o.payment_status === 'refunded' ? '<span class="badge badge-warn">Refund</span>' : '<span class="badge badge-bad">Batal</span>'}</td>
    <td class="num"><b>${rp(o.total)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="empty"><div class="ico">🧾</div>Belum ada transaksi di tanggal ini</div>';
  $$('#h-list tr[data-id]', el).forEach((r) => (r.onclick = () => openOrderDetail(st.history.find((o) => o.id === +r.dataset.id))));
}

// ================================================================ SHIFT
function openShiftModal() {
  openModal({
    title: 'Buka Shift Kasir',
    body: `<p class="muted" style="margin-top:0">Hitung uang tunai di laci sebelum mulai berjualan. Ini dipakai untuk rekap kas saat tutup shift.</p>
      <div class="field"><label>Modal awal (uang di laci)</label><input class="input cash-input tnum" id="sh-cash" inputmode="numeric" placeholder="0" autofocus></div>
      <div class="quick" style="margin-top:10px">${[0, 100000, 200000, 500000].map((v) => `<button data-v="${v}">${v ? fmtNum(v) : 'Rp0'}</button>`).join('')}</div>`,
    foot: '<button class="btn" data-close>Nanti saja</button><button class="btn btn-primary" id="sh-ok">Buka Shift</button>',
    onMount: (el, m) => {
      const inp = $('#sh-cash', el);
      inp.oninput = () => { const n = num(inp.value); inp.value = n ? fmtNum(n) : ''; };
      $$('.quick button', el).forEach((b) => (b.onclick = () => { inp.value = fmtNum(+b.dataset.v); }));
      $('#sh-ok', el).onclick = async () => {
        try { await api.post('/api/shifts/open', { opening_cash: num(inp.value) }); m.close(); toast('Shift dibuka. Selamat berjualan! 🚀', 'ok'); loadShift(); }
        catch (e) { toast(e.message, 'bad'); }
      };
    },
  });
}
async function openCloseShift() {
  await loadShift();
  const s = st.shift; if (!s) return openShiftModal();
  openModal({
    title: 'Tutup Shift', size: 'wide',
    body: `<div class="grid-3" style="margin-bottom:14px">
        <div class="card card-pad"><div class="muted small">Dibuka</div><b>${fmtDateTime(s.opened_at)}</b><div class="muted small">${esc(s.staff_name || '')}</div></div>
        <div class="card card-pad"><div class="muted small">Transaksi</div><b style="font-size:20px">${s.transactions}</b></div>
        <div class="card card-pad"><div class="muted small">Total penjualan</div><b style="font-size:20px" class="tnum">${rp(s.sales)}</b></div>
      </div>
      <div class="sum tnum card card-pad">
        ${Object.entries(s.by_method).map(([k, v]) => `<div class="r"><span>${esc(k)}</span><span>${rp(v)}</span></div>`).join('') || '<div class="muted">Belum ada pembayaran</div>'}
        <div class="divider"></div>
        <div class="r"><span>Modal awal</span><span>${rp(s.opening_cash)}</span></div>
        <div class="r"><span>Penjualan tunai</span><span>${rp(s.cash_sales)}</span></div>
        ${s.cash_in ? `<div class="r"><span>Kas masuk</span><span>+${rp(s.cash_in)}</span></div>` : ''}
        ${s.cash_out ? `<div class="r"><span>Kas keluar</span><span>−${rp(s.cash_out)}</span></div>` : ''}
        <div class="r total"><span>Kas seharusnya</span><span>${rp(s.expected_cash)}</span></div>
      </div>
      <div class="field" style="margin-top:14px"><label>Uang tunai aktual di laci</label><input class="input cash-input tnum" id="cs-cash" inputmode="numeric" placeholder="Hitung lalu masukkan" autofocus></div>
      <div class="change-box" id="cs-diff" style="margin-top:10px"><span>Selisih</span><span>-</span></div>
      <div class="field" style="margin-top:10px"><label>Catatan</label><input class="input" id="cs-note" placeholder="Opsional"></div>`,
    foot: '<button class="btn" id="cs-print">🖨 Cetak Rekap</button><button class="btn" id="cs-cash">💸 Kas masuk/keluar</button><div class="grow"></div><button class="btn" data-close>Batal</button><button class="btn btn-bad" id="cs-ok">Tutup Shift</button>',
    onMount: (el, m) => {
      const inp = $('#cs-cash', el);
      inp.oninput = () => {
        const n = num(inp.value); inp.value = n ? fmtNum(n) : '';
        const d = n - s.expected_cash;
        $('#cs-diff', el).className = 'change-box ' + (d < 0 ? 'short' : '');
        $('#cs-diff', el).innerHTML = `<span>Selisih ${d === 0 ? '(pas ✓)' : d > 0 ? '(lebih)' : '(kurang)'}</span><span class="tnum">${rp(d)}</span>`;
      };
      $('#cs-print', el).onclick = () => printHTML(`<div class="receipt"><div class="c b">${esc(st.settings.store_name)}</div><div class="c">REKAP SHIFT</div><div class="hr"></div>
        <div class="r"><span>Kasir</span><span>${esc(s.staff_name || '')}</span></div><div class="r"><span>Buka</span><span>${fmtDateTime(s.opened_at)}</span></div>
        <div class="r"><span>Cetak</span><span>${fmtDateTime(new Date().toISOString().slice(0, 19).replace('T', ' '))}</span></div><div class="hr"></div>
        <div class="r"><span>Transaksi</span><span>${s.transactions}</span></div><div class="r"><span>Penjualan</span><span>${fmtNum(s.sales)}</span></div><div class="hr"></div>
        ${Object.entries(s.by_method).map(([k, v]) => `<div class="r"><span>${esc(k)}</span><span>${fmtNum(v)}</span></div>`).join('')}<div class="hr"></div>
        <div class="r"><span>Modal awal</span><span>${fmtNum(s.opening_cash)}</span></div><div class="r"><span>Kas seharusnya</span><span>${fmtNum(s.expected_cash)}</span></div>
        <div class="r"><span>Kas aktual</span><span>${inp.value || '-'}</span></div></div>`);
      $('#cs-cash', el).onclick = () => { m.close(); openCashMove(); };
      $('#cs-ok', el).onclick = async () => {
        if (!inp.value) return toast('Masukkan jumlah uang aktual dulu', 'warn');
        try { await api.post('/api/shifts/close', { closing_cash: num(inp.value), note: $('#cs-note', el).value }); m.close(); toast('Shift ditutup', 'ok'); loadShift(); }
        catch (e) { toast(e.message, 'bad'); }
      };
    },
  });
}

// ================================================================ MISC
function openUserMenu() {
  openModal({
    title: esc(st.staff.name),
    body: `<div class="muted" style="margin-top:-8px;margin-bottom:14px">${esc(st.staff.role_label || st.staff.role)}</div>
      <div class="col" style="gap:10px">
        <div class="label">Operasional</div>
        <button class="btn btn-block" id="um-cash">💸 Kas masuk / keluar</button>
        ${isMgr() ? '<a class="btn btn-block" href="/admin/">📊 Back Office &amp; Laporan</a>' : ''}
        <div class="label" style="margin-top:4px">Layar &amp; Aplikasi Lain</div>
        <div class="grid-2" style="gap:8px">
          <a class="btn" href="/kitchen/" target="_blank">👨‍🍳 Dapur</a>
          <a class="btn" href="/queue/" target="_blank">📺 Antrian</a>
          <a class="btn" href="/order/" target="_blank">📱 Menu QR</a>
          <a class="btn" href="/waiter/">🙋 Pelayan</a>
          ${isMgr() ? '<a class="btn" href="/owner/">📈 Owner</a>' : ''}
          <a class="btn" href="/display/?t=${TERMINAL}" target="_blank">🖥 Display</a>
        </div>
        <div class="label" style="margin-top:4px">Perangkat &amp; Akun</div>
        <button class="btn btn-block" id="um-acc">👤 Akun saya (PIN &amp; perangkat)</button>
        <div class="grid-2" style="gap:8px">
          <button class="btn" id="um-theme">🌓 Tema: ${themeLabel()}</button>
          <button class="btn" id="um-full">⛶ Layar penuh</button>
        </div>
        <button class="btn btn-block" id="um-push">🔔 Notifikasi perangkat ini</button>
        ${canInstall() ? '<button class="btn btn-block" id="um-install">📲 Install aplikasi Kasir</button>' : ''}
        <button class="btn btn-block btn-bad" id="um-out" style="margin-top:4px">Keluar</button>
      </div>`,
    onMount: (el) => {
      $('#um-push', el).onclick = () => staffPushFlow();
      if ($('#um-install', el)) $('#um-install', el).onclick = () => doInstall('Kasir');
      $('#um-cash', el).onclick = openCashMove;
      $('#um-acc', el).onclick = openAccount;
      $('#um-theme', el).onclick = (e) => { cycleTheme(); e.target.textContent = '🌓 Tema: ' + themeLabel(); };
      $('#um-full', el).onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
      $('#um-out', el).onclick = async () => { await api.post('/api/auth/logout').catch(() => { }); Auth.token = null; location.reload(); };
    },
  });
}
function renderBell() {
  const c = $('#cnt-calls'); const b = $('#bell');
  c.textContent = st.calls.length; c.classList.toggle('hidden', !st.calls.length); b.classList.toggle('ring', !!st.calls.length);
}
async function loadCalls() {
  st.calls = await api.get('/api/waiter-calls').catch(() => st.calls);
  renderBell();
}
function openCalls() {
  const m = openModal({
    title: '🔔 Panggilan dari Meja',
    body: st.calls.length ? st.calls.map((c) => `<div class="payline" style="margin-bottom:8px"><span><b>${esc(c.table)}</b> — ${esc(c.reason)} <span class="muted small">${fmtTime(c.at)}</span></span><button class="btn btn-sm btn-ok" data-id="${c.id}">Selesai</button></div>`).join('')
      : '<div class="empty"><div class="ico">🔕</div>Tidak ada panggilan</div>',
    onMount: (el) => $$('[data-id]', el).forEach((b) => (b.onclick = async () => {
      await api.post(`/api/waiter-calls/${b.dataset.id}/done`).catch((e) => toast(e.message, 'bad'));
      await loadCalls(); m.close(); if (st.calls.length) openCalls();
    })),
  });
}
function onEvent(e) {
  if (e.type === 'waitlist' || e.type === 'reservation') { loadWaitlist(); if (e.type === 'reservation') toast('📅 Ada reservasi baru/diperbarui'); }
  if (e.type === 'printer_error') toast('🖨 ' + e.error, 'bad');
  if (e.type === 'low_stock' && isMgr()) toast(`⚠️ Stok menipis: ${e.name} (sisa ${Math.round(e.stock * 100) / 100} ${e.unit})`, 'warn');
  if (e.type === 'order') {
    if (e.new_self_order) { chime('new'); toast(`🛎️ Pesanan online baru${e.table ? ' · ' + e.table : ''}`, 'warn'); }
    loadOrdersSoon();
  } else if (e.type === 'call') {
    toast(`✅ ${e.queue_label} siap ${e.table ? 'diantar ke ' + e.table : 'diambil'}`, 'ok');
  } else if (e.type === 'waiter') {
    chime('alert'); haptic([100, 50, 100]); toast(`🔔 ${e.table}: ${e.reason}`, 'warn'); loadCalls();
  } else if (e.type === 'waiter_done') {
    loadCalls();
  } else if (e.type === 'catalog' || e.type === 'settings') {
    loadCatalog().then(() => { renderCats(); renderGrid(); renderCart(); });
  }
}

// ================================================================ KAS MASUK / KELUAR
function openCashMove() {
  let type = 'out';
  const CATS = { out: ['Belanja bahan', 'Operasional', 'Gaji / uang makan', 'Transport', 'Setoran bank', 'Lainnya'], in: ['Tambah modal', 'Lainnya'] };
  openModal({
    title: '💸 Kas masuk / keluar',
    body: `<div class="seg full" id="cm-t" style="margin-bottom:12px"><button data-t="out">Kas keluar</button><button data-t="in">Kas masuk</button></div>
      <div class="field"><label>Nominal</label><input class="input cash-input tnum" id="cm-amt" inputmode="numeric" placeholder="0" autofocus></div>
      <div class="field" style="margin-top:10px"><label>Kategori</label><div class="row wrap" id="cm-cat"></div></div>
      <div class="field" style="margin-top:10px"><label>Keterangan</label><input class="input" id="cm-note" placeholder="mis. beli es batu 2 karung"></div>
      <p class="muted small">Kas keluar oleh kasir butuh persetujuan PIN manajer. Semua tercatat di rekap shift & log audit.</p>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="cm-ok">Simpan</button>',
    onMount: (el, m) => {
      let cat = '';
      const draw = () => {
        $$('#cm-t button', el).forEach((b) => b.classList.toggle('active', b.dataset.t === type));
        if (!CATS[type].includes(cat)) cat = CATS[type][0];
        $('#cm-cat', el).innerHTML = CATS[type].map((c) => `<button class="chip ${c === cat ? 'active' : ''}" data-c="${esc(c)}" style="height:32px">${esc(c)}</button>`).join('');
        $$('#cm-cat .chip', el).forEach((b) => (b.onclick = () => { cat = b.dataset.c; draw(); }));
      };
      $$('#cm-t button', el).forEach((b) => (b.onclick = () => { type = b.dataset.t; draw(); }));
      const inp = $('#cm-amt', el); inp.oninput = () => { const n = num(inp.value); inp.value = n ? fmtNum(n) : ''; };
      $('#cm-ok', el).onclick = async () => {
        try {
          await withApproval((ap) => api.post('/api/shifts/cash', { type, amount: num(inp.value), category: cat, note: $('#cm-note', el).value, ...ap }));
          m.close(); toast(type === 'out' ? 'Kas keluar dicatat' : 'Kas masuk dicatat', 'ok'); loadShift();
        } catch (e) { if (!e.cancelled) toast(e.message, 'bad'); }
      };
      draw();
    },
  });
}

// ================================================================ WAITING LIST & RESERVASI
st.waitlist = []; st.reservations = []; st.resDate = todayStr();
async function loadWaitlist() {
  if (st.settings.waitlist_enabled === '0' && st.settings.reservation_enabled === '0') return;
  try {
    [st.waitlist, st.reservations] = await Promise.all([api.get('/api/waitlist'), api.get('/api/reservations?date=' + st.resDate)]);
  } catch { return; }
  const n = st.waitlist.filter((w) => w.status === 'waiting').length;
  ['#cnt-wl', '#tcnt-wl'].forEach((sel) => { const c = $(sel); if (c) { c.textContent = n; c.classList.toggle('hidden', !n); c.style.background = 'var(--info)'; } });
  if (st.view === 'waitlist') renderWaitlist();
}
const WL_STATUS = { waiting: ['Menunggu', 'badge-info'], called: ['Dipanggil', 'badge-warn'], seated: ['Duduk', 'badge-ok'], cancelled: ['Batal', ''], noshow: ['Tidak datang', 'badge-bad'] };
const RES_STATUS = { booked: ['Baru', 'badge-info'], confirmed: ['Terkonfirmasi', 'badge-brand'], arrived: ['Datang', 'badge-ok'], cancelled: ['Batal', ''], noshow: ['Tidak datang', 'badge-bad'] };
function renderWaitlist() {
  const el = $('#v-waitlist');
  const active = st.waitlist.filter((w) => ['waiting', 'called'].includes(w.status));
  const done = st.waitlist.filter((w) => !['waiting', 'called'].includes(w.status));
  const busy = new Set(st.orders.filter((o) => o.table_id).map((o) => o.table_id));
  const freeTables = st.tables.filter((t) => !busy.has(t.id));
  el.innerHTML = `<div class="board"><div class="board-head"><h3>🧍 Waiting list & 📅 Reservasi</h3>
      <span class="badge badge-ok">${freeTables.length} meja kosong</span><div class="grow"></div>
      <a class="btn btn-sm" href="/antre/" target="_blank">🔗 Halaman antre pelanggan</a></div>
    <div class="board-body"><div class="wl-grid">
      <div class="card card-pad"><div class="row between" style="margin-bottom:10px"><h3>Waiting list hari ini</h3><button class="btn btn-sm btn-primary" id="wl-add">＋ Tamu</button></div>
        ${active.length ? active.map((w) => `<div class="wl-row ${w.status}" data-id="${w.id}">
          <div class="wl-num">${esc(w.label)}</div>
          <div class="grow"><b>${esc(w.name)}</b> · 👥 ${w.party_size}${w.source === 'self' ? ' <span class="badge badge-info">📱</span>' : ''}<div class="muted small">⏱ ${ago(w.created_at)}${w.phone ? ' · ' + esc(w.phone) : ''}${w.table_name ? ' · 🪑 ' + esc(w.table_name) : ''}${w.note ? ' · ' + esc(w.note) : ''}</div></div>
          <span class="badge ${WL_STATUS[w.status][1]}">${WL_STATUS[w.status][0]}</span>
          <div class="row" style="gap:4px">${w.status === 'waiting' ? '<button class="btn btn-sm btn-primary" data-a="call">📣 Panggil</button>' : '<button class="btn btn-sm" data-a="call">📣 Ulang</button>'}
            <button class="btn btn-sm btn-ok" data-a="seat">✓ Duduk</button><button class="btn btn-sm btn-ghost" data-a="more">⋯</button></div></div>`).join('')
          : '<div class="empty" style="padding:30px"><div class="ico">🪑</div>Belum ada tamu menunggu</div>'}
        ${done.length ? `<details style="margin-top:10px"><summary class="muted small">Riwayat hari ini (${done.length})</summary>${done.map((w) => `<div class="row small" style="padding:6px 0"><b>${esc(w.label)}</b> ${esc(w.name)} <span class="badge ${WL_STATUS[w.status][1]}">${WL_STATUS[w.status][0]}</span></div>`).join('')}</details>` : ''}
      </div>
      <div class="card card-pad"><div class="row between wrap" style="margin-bottom:10px"><h3>Reservasi</h3><div class="row"><input type="date" class="input" id="rs-date" value="${st.resDate}" style="height:34px;width:auto"><button class="btn btn-sm btn-primary" id="rs-add">＋</button></div></div>
        ${st.reservations.length ? st.reservations.map((r) => `<div class="wl-row" data-rid="${r.id}">
          <div class="wl-num" style="font-size:15px">${esc(r.time)}</div>
          <div class="grow"><b>${esc(r.name)}</b> · 👥 ${r.party_size}${r.source === 'self' ? ' <span class="badge badge-info">📱 online</span>' : ''}<div class="muted small">${r.phone ? esc(r.phone) : ''}${r.table_name ? ' · 🪑 ' + esc(r.table_name) : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
          <span class="badge ${RES_STATUS[r.status][1]}">${RES_STATUS[r.status][0]}</span>
          <div class="row" style="gap:4px">${r.status === 'booked' ? '<button class="btn btn-sm" data-r="confirmed">Konfirmasi</button>' : ''}${['booked', 'confirmed'].includes(r.status) ? '<button class="btn btn-sm btn-ok" data-r="arrived">Datang</button><button class="btn btn-sm btn-ghost" data-r="more">⋯</button>' : ''}</div></div>`).join('')
          : '<div class="empty" style="padding:30px"><div class="ico">📅</div>Tidak ada reservasi di tanggal ini</div>'}
      </div></div></div></div>`;
  const wa = (phone, text) => { let p = String(phone || '').replace(/\D/g, ''); if (p.startsWith('0')) p = '62' + p.slice(1); return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
  const pickTableFor = (title) => new Promise((resolve) => {
    openModal({ title, body: `<div class="tmap">${freeTables.map((t) => `<button class="tcell" data-t="${t.id}" style="aspect-ratio:1.6"><div class="tname">${esc(t.name)}</div><div class="muted small">👥 ${t.seats}</div></button>`).join('') || '<div class="muted">Tidak ada meja kosong</div>'}</div>`,
      foot: '<button class="btn" id="nt">Tanpa pilih meja</button>', onClose: () => resolve(undefined),
      onMount: (m, h) => { $$('[data-t]', m).forEach((b) => (b.onclick = () => { resolve(+b.dataset.t); h.close(); })); $('#nt', m).onclick = () => { resolve(null); h.close(); }; } });
  });
  const wAct = async (w, a, body = {}) => { try { await api.post(`/api/waitlist/${w.id}/${a}`, body); loadWaitlist(); } catch (e) { toast(e.message, 'bad'); } };
  $$('.wl-row[data-id]', el).forEach((row) => {
    const w = st.waitlist.find((x) => x.id === +row.dataset.id);
    $$('[data-a]', row).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.a;
      if (a === 'call') {
        const tid = w.table_id || (await pickTableFor(`Panggil ${w.label} — pilih meja`));
        if (tid === undefined) return;
        await wAct(w, 'call', { table_id: tid });
        toast(`📣 ${w.label} dipanggil — tampil di layar antrian`, 'ok');
      } else if (a === 'seat') {
        const tid = w.table_id || (await pickTableFor(`${w.name} duduk di meja…`));
        if (tid === undefined) return;
        await wAct(w, 'seat', { table_id: tid });
        if (tid && (await confirmDialog(`Mulai pesanan untuk ${esc(w.name)} di ${esc(st.tables.find((t) => t.id === tid)?.name || '')}?`, { ok: 'Mulai pesanan' }))) {
          resetCart(); Object.assign(st.cart, { table_id: tid, type: 'dine_in', customer_name: w.name, customer_phone: w.phone }); setView('sell'); renderCart();
        }
      } else {
        openModal({ title: `${esc(w.label)} · ${esc(w.name)}`, body: '<div class="col">'
          + (w.phone ? `<a class="btn btn-block" target="_blank" href="${wa(w.phone, `Halo ${w.name}, meja Anda di ${st.settings.store_name} sudah siap. Nomor antrian ${w.label}. Silakan menuju kasir 🙏`)}">💬 Kabari via WhatsApp</a>` : '')
          + (w.status === 'called' ? '<button class="btn btn-block" data-x="requeue">↩ Kembalikan ke antrean</button>' : '')
          + '<button class="btn btn-block" data-x="noshow">🚫 Tidak datang</button><button class="btn btn-block btn-bad" data-x="cancel">Batalkan</button></div>',
          onMount: (m, h) => $$('[data-x]', m).forEach((x) => (x.onclick = () => { h.close(); wAct(w, x.dataset.x); })) });
      }
    }));
  });
  $$('.wl-row[data-rid]', el).forEach((row) => {
    const r = st.reservations.find((x) => x.id === +row.dataset.rid);
    const upd = async (body) => { try { await api.put('/api/reservations/' + r.id, body); loadWaitlist(); } catch (e) { toast(e.message, 'bad'); } };
    $$('[data-r]', row).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.r;
      if (a === 'confirmed') {
        const tid = await pickTableFor('Siapkan meja untuk reservasi (opsional)');
        if (tid === undefined) return;
        await upd({ status: 'confirmed', table_id: tid });
        if (r.phone && (await confirmDialog('Kirim konfirmasi ke pelanggan via WhatsApp?', { ok: '💬 Kirim WA' }))) window.open(wa(r.phone, `Halo ${r.name}, reservasi Anda di ${st.settings.store_name} untuk ${r.party_size} orang pada ${r.date} jam ${r.time} sudah TERKONFIRMASI. Sampai jumpa! 🙏`), '_blank');
      } else if (a === 'arrived') {
        await upd({ status: 'arrived' });
        if (await confirmDialog(`Mulai pesanan untuk ${esc(r.name)}?`, { ok: 'Mulai pesanan' })) {
          resetCart(); Object.assign(st.cart, { table_id: r.table_id || null, type: 'dine_in', customer_name: r.name, customer_phone: r.phone }); setView('sell'); renderCart();
        }
      } else {
        openModal({ title: esc(r.name), body: '<div class="col"><button class="btn btn-block" data-x="noshow">🚫 Tidak datang</button><button class="btn btn-block btn-bad" data-x="cancelled">Batalkan reservasi</button></div>',
          onMount: (m, h) => $$('[data-x]', m).forEach((x) => (x.onclick = () => { h.close(); upd({ status: x.dataset.x }); })) });
      }
    }));
  });
  $('#rs-date', el).onchange = (e) => { st.resDate = e.target.value; loadWaitlist(); };
  $('#wl-add', el).onclick = () => openModal({
    title: '＋ Tamu waiting list',
    body: `<div class="col"><div class="field"><label>Nama</label><input class="input" id="w-n" autofocus></div>
      <div class="grid-2"><div class="field"><label>Jumlah orang</label><input class="input" id="w-p" inputmode="numeric" value="2"></div><div class="field"><label>No. WhatsApp</label><input class="input" id="w-ph" inputmode="tel"></div></div>
      <div class="field"><label>Catatan</label><input class="input" id="w-note" placeholder="mis. minta smoking area"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="w-ok">Tambah</button>',
    onMount: (m, h) => { $('#w-ok', m).onclick = async () => { try { const w = await api.post('/api/waitlist', { name: $('#w-n', m).value, party_size: num($('#w-p', m).value), phone: $('#w-ph', m).value, note: $('#w-note', m).value }); h.close(); toast(`Nomor antre ${w.label}`, 'ok'); loadWaitlist(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
  $('#rs-add', el).onclick = () => openModal({
    title: '＋ Reservasi',
    body: `<div class="col"><div class="grid-2"><div class="field"><label>Nama</label><input class="input" id="r-n" autofocus></div><div class="field"><label>No. WhatsApp</label><input class="input" id="r-ph" inputmode="tel"></div></div>
      <div class="grid-3"><div class="field"><label>Tanggal</label><input type="date" class="input" id="r-d" value="${st.resDate}"></div><div class="field"><label>Jam</label><input type="time" class="input" id="r-t" value="19:00"></div><div class="field"><label>Orang</label><input class="input" id="r-p" inputmode="numeric" value="4"></div></div>
      <div class="field"><label>Meja</label><select class="input" id="r-tb"><option value="">Belum ditentukan</option>${st.tables.map((t) => `<option value="${t.id}">${esc(t.name)} (${t.seats})</option>`).join('')}</select></div>
      <div class="field"><label>Catatan</label><input class="input" id="r-note" placeholder="mis. ulang tahun, butuh kursi bayi"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="r-ok">Simpan</button>',
    onMount: (m, h) => { $('#r-ok', m).onclick = async () => { try { await api.post('/api/reservations', { name: $('#r-n', m).value, phone: $('#r-ph', m).value, date: $('#r-d', m).value, time: $('#r-t', m).value, party_size: num($('#r-p', m).value), table_id: $('#r-tb', m).value, note: $('#r-note', m).value }); h.close(); st.resDate = $('#r-d', m).value; toast('Reservasi disimpan', 'ok'); loadWaitlist(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
}

// ================================================================ TOP-UP SALDO MEMBER
function openTopup(phone, name) {
  openModal({
    title: '👛 Top-up saldo member',
    body: `<div class="col"><div class="grid-2"><div class="field"><label>No. HP</label><input class="input" id="tp-ph" value="${esc(phone || '')}" inputmode="tel"></div><div class="field"><label>Nama</label><input class="input" id="tp-n" value="${esc(name || '')}"></div></div>
      <div class="field"><label>Nominal</label><input class="input cash-input tnum" id="tp-a" inputmode="numeric" placeholder="0" autofocus></div>
      <div class="quick">${[50000, 100000, 200000, 500000].map((v) => `<button data-v="${v}">${fmtNum(v)}</button>`).join('')}</div>
      <div class="field"><label>Dibayar dengan</label><div class="seg full" id="tp-m">${['Tunai', 'QRIS', 'Transfer', 'Debit'].map((m, i) => `<button data-m="${m}" class="${i ? '' : 'active'}">${m}</button>`).join('')}</div></div>
      <div class="muted small">Saldo bisa dipakai bayar di kasir (metode 👛 Saldo). Top-up tunai masuk kas shift, tidak dihitung sebagai penjualan.</div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="tp-ok">Top-up</button>',
    onMount: (el, m) => {
      let method = 'Tunai';
      const a = $('#tp-a', el); a.oninput = () => { const n = num(a.value); a.value = n ? fmtNum(n) : ''; };
      $$('.quick button', el).forEach((b) => (b.onclick = () => { a.value = fmtNum(+b.dataset.v); }));
      $$('#tp-m button', el).forEach((b) => (b.onclick = () => { method = b.dataset.m; $$('#tp-m button', el).forEach((x) => x.classList.toggle('active', x === b)); }));
      $('#tp-ok', el).onclick = async () => {
        try {
          const c = await api.post('/api/customers/topup', { phone: $('#tp-ph', el).value, name: $('#tp-n', el).value, amount: num(a.value), method });
          m.close(); toast(`Saldo ${c.name} sekarang ${rp(c.balance)}`, 'ok'); loadShift();
          if (st.cart.customer_phone && st.cart.customer_phone.replace(/\D/g, '') === c.phone) st.cart.customer = c;
        } catch (e) { toast(e.message, 'bad'); }
      };
    },
  });
}

// ================================================================ SPLIT BILL / PINDAH MEJA / GABUNG BILL
function orderTools(o) {
  openModal({
    title: `${esc(o.queue_label || '#' + o.code)} · alat bill`,
    body: `<div class="col">
      <button class="btn btn-lg btn-block" data-t="split">✂️ Split bill per item <span class="muted small">— bayar terpisah</span></button>
      <button class="btn btn-lg btn-block" data-t="move">🪑 Pindah meja</button>
      <button class="btn btn-lg btn-block" data-t="merge">🔗 Gabung dengan bill lain</button></div>`,
    onMount: (el, m) => $$('[data-t]', el).forEach((b) => (b.onclick = () => { m.close(); ({ split: splitBill, move: moveTable, merge: mergeBill })[b.dataset.t](o); })),
  });
}
function splitBill(o) {
  const q = Object.fromEntries(o.items.map((i) => [i.id, 0]));
  const m = openModal({
    title: '✂️ Split bill', size: 'wide',
    body: `<p class="muted" style="margin-top:0">Pilih item yang dipindah ke bill baru (mis. dibayar teman). Status dapur tetap.</p>
      <div class="field" style="margin-bottom:10px"><label>Nama bill baru</label><input class="input" id="sp-n" placeholder="mis. Ani"></div>
      <div id="sp-list"></div><div class="sum tnum card card-pad" id="sp-sum" style="margin-top:10px"></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="sp-ok">Pisahkan</button>',
    onMount: (el) => {
      const draw = () => {
        $('#sp-list', el).innerHTML = o.items.map((i) => `<div class="line" style="align-items:center"><div class="info"><div class="name">${esc(i.name)}</div><div class="muted small">${i.qty}× · ${rp(i.unit_price)}</div></div>
          <div class="qty"><button data-d="-1" data-i="${i.id}">−</button><span>${q[i.id]}</span><button data-d="1" data-i="${i.id}">+</button></div><button class="btn btn-sm btn-ghost" data-all="${i.id}">Semua</button></div>`).join('');
        const moved = o.items.reduce((a, i) => a + q[i.id] * i.unit_price, 0);
        $('#sp-sum', el).innerHTML = `<div class="r"><span>Pindah ke bill baru</span><b>${rp(moved)}</b></div><div class="r"><span>Sisa di bill ini</span><span>${rp(o.subtotal - moved)}</span></div><div class="muted small">* sebelum pajak/service</div>`;
        $$('[data-d]', el).forEach((b) => (b.onclick = () => { const it = o.items.find((x) => x.id === +b.dataset.i); q[it.id] = Math.max(0, Math.min(it.qty, q[it.id] + +b.dataset.d)); draw(); }));
        $$('[data-all]', el).forEach((b) => (b.onclick = () => { const it = o.items.find((x) => x.id === +b.dataset.all); q[it.id] = q[it.id] === it.qty ? 0 : it.qty; draw(); }));
      };
      draw();
      $('#sp-ok', el).onclick = async () => {
        const items = Object.entries(q).filter(([, v]) => v > 0).map(([k, v]) => ({ item_id: +k, qty: v }));
        if (!items.length) return toast('Pilih item yang dipisah', 'warn');
        try {
          const r = await api.post(`/api/orders/${o.id}/split`, { items, customer_name: $('#sp-n', el).value });
          m.close(); loadOrders(); toast(`Bill dipisah: #${r.created.code} ${rp(r.created.total)}`, 'ok');
          if (await confirmDialog(`Bayar bill baru <b>${esc(r.created.customer_name || '#' + r.created.code)}</b> (${rp(r.created.total)}) sekarang?`, { ok: '💳 Bayar sekarang' })) openPayment(r.created);
        } catch (e) { toast(e.message, 'bad'); }
      };
    },
  });
}
function moveTable(o) {
  const busy = new Set(st.orders.filter((x) => x.table_id && x.id !== o.id).map((x) => x.table_id));
  openModal({
    title: '🪑 Pindah ke meja…', size: 'wide',
    body: `<div class="tmap">${st.tables.map((t) => `<button class="tcell ${busy.has(t.id) ? 'busy' : ''} ${t.id === o.table_id ? 'ready' : ''}" data-t="${t.id}" style="aspect-ratio:1.6"><div class="tname">${esc(t.name)}</div><div class="muted small">${busy.has(t.id) ? '● Terisi' : '👥 ' + t.seats}</div></button>`).join('')}</div>`,
    onMount: (el, m) => $$('[data-t]', el).forEach((b) => (b.onclick = async () => {
      try { const r = await api.post(`/api/orders/${o.id}/move`, { table_id: +b.dataset.t }); m.close(); loadOrders(); toast(`Dipindah ke ${r.table_name}`, 'ok'); } catch (e) { toast(e.message, 'bad'); }
    })),
  });
}
function mergeBill(o) {
  const others = st.orders.filter((x) => x.id !== o.id && x.payment_status === 'unpaid' && x.status !== 'pending');
  openModal({
    title: `🔗 Gabungkan ke ${esc(o.queue_label || '#' + o.code)}`, size: 'wide',
    body: others.length ? `<p class="muted" style="margin-top:0">Pilih bill yang ingin digabung. Semua itemnya pindah ke bill ini.</p><div class="ocards">${others.map(orderCard).join('')}</div>` : '<div class="empty">Tidak ada bill lain yang belum dibayar</div>',
    onMount: (el, m) => $$('.ocard', el).forEach((c) => (c.onclick = async () => {
      const f = others.find((x) => x.id === +c.dataset.id);
      if (!(await confirmDialog(`Gabung <b>${esc(f.queue_label || '#' + f.code)}</b> (${rp(f.total)}) ke bill ini?`, { ok: 'Gabungkan' }))) return;
      try { const r = await api.post(`/api/orders/${o.id}/merge`, { from_id: f.id }); m.close(); loadOrders(); toast(`Digabung · total ${rp(r.total)}`, 'ok'); openOrderDetail(r); } catch (e) { toast(e.message, 'bad'); }
    })),
  });
}

// alamat publik untuk link struk/kartu member (domain Vercel/Railway atau IP jaringan)
let PUBLIC_BASE = location.origin;
api.get('/api/info').then((i) => { if (i.base) PUBLIC_BASE = i.base; }).catch(() => { });
