/* Effixia — Back Office */
const A = { staff: null, settings: {}, categories: [] };
const root = $('#root');
window.addEventListener('effixia:logout', () => location.reload());
const STATIONS = { kitchen: '🍳 Dapur', bar: '🥤 Bar', none: '📦 Tanpa dapur (barang jadi)' };
const ROLES = { owner: 'Pemilik', admin: 'Manajer', cashier: 'Kasir', waiter: 'Pelayan', kitchen: 'Dapur' };
const dateAdd = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);

const CORE_PAGES = [
  ['dashboard', '📊', 'Dashboard'],
  ['products', '🍔', 'Produk'],
  ['categories', '🗂️', 'Kategori'],
  ['tables', '🪑', 'Meja & QR Order'],
  ['reports', '📈', 'Laporan'],
  ['staff', '👥', 'Staf & Akses'],
  ['settings', '⚙️', 'Pengaturan'],
];
const ADV_PAGES = [
  ['promos', '🎁', 'Promo Otomatis'],
  ['vouchers', '🏷️', 'Voucher'],
  ['inventory', '📦', 'Bahan & Stok'],
  ['purchasing', '🧾', 'Supplier & PO'],
  ['customers', '⭐', 'Pelanggan'],
  ['attendance', '⏱', 'Absensi Staf'],
  ['analytics', '🧠', 'Analitik'],
  ['reviews', '💬', 'Ulasan'],
  ['audit', '🛡️', 'Log Aktivitas'],
  ['backup', '💾', 'Backup & Data'],
  ['system', '🖥', 'Status Sistem'],
];

boot();
async function boot() {
  const status = await api.get('/api/setup/status').catch(() => ({ setup_done: true }));
  if (!status.setup_done) { location.href = '/'; return; }
  const pub = await api.get('/api/settings/public').catch(() => ({}));
  applyTheme(pub.theme_color);
  A.staff = await ensureLogin(root, { title: 'Back Office', subtitle: 'Khusus pemilik & manajer', storeName: pub.store_name, logo: pub.logo_emoji });
  if (!['owner', 'admin'].includes(A.staff.role)) {
    root.innerHTML = `<div class="pin-screen"><div class="pin-card"><div class="pin-logo">🔒</div><h2>Akses terbatas</h2><p class="muted">Back office hanya untuk Pemilik / Manajer.</p>
      <a class="btn btn-primary btn-block" href="/pos/">Buka Kasir</a><button class="btn btn-block" style="margin-top:8px" id="lo">Ganti akun</button></div></div>`;
    $('#lo').onclick = () => { Auth.token = null; location.reload(); };
    return;
  }
  await loadSettings();
  shell();
  window.onhashchange = route;
  route();
}
async function loadSettings() { A.settings = await api.get('/api/admin/settings'); applyTheme(A.settings.theme_color); }

function shell() {
  const navItem = ([p, ic, lbl]) => `<a class="nav" href="#/${p}" data-p="${p}"><span>${ic}</span>${lbl}</a>`;
  root.innerHTML = `<div class="layout">
    <aside class="side" id="side">
      <div class="brand"><div class="lg">${esc(A.settings.logo_emoji)}</div><div class="ellipsis">${esc(A.settings.store_name)}<div class="muted small" style="font-weight:600">Back Office</div></div></div>
      ${CORE_PAGES.map(navItem).join('')}
      <details id="adv-nav" style="margin-top:8px">
        <summary class="sep" style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center"><span>Fitur Lanjutan</span><span>▾</span></summary>
        <div style="margin-top:2px">${ADV_PAGES.map(navItem).join('')}</div>
      </details>
      <div class="grow"></div>
      <div class="sep">Aplikasi</div>
      <a class="nav" href="/pos/">🧾 Buka Kasir</a><a class="nav" href="/kitchen/" target="_blank">👨‍🍳 Layar Dapur</a><a class="nav" href="/queue/" target="_blank">📺 Layar Antrian</a>
      <a class="nav" href="/owner/">📈 App Owner (HP)</a><a class="nav" href="/waiter/">🙋 App Pelayan (HP)</a>
      <a class="nav" href="#" id="acc-tg">👤 Akun saya</a>
      <a class="nav" href="#" id="theme-tg">🌓 Tema: <span id="theme-l"></span></a>
      <a class="nav" href="#" id="logout" style="color:var(--bad)">⏻ Keluar (${esc(A.staff.name)})</a>
    </aside>
    <main class="main" id="main"></main>
  </div>`;
  $('#theme-l').textContent = themeLabel();
  $('#acc-tg').onclick = (e) => { e.preventDefault(); openAccount(); };
  $('#theme-tg').onclick = (e) => { e.preventDefault(); cycleTheme(); $('#theme-l').textContent = themeLabel(); };
  $('#logout').onclick = async (e) => { e.preventDefault(); await api.post('/api/auth/logout').catch(() => { }); Auth.token = null; location.href = '/'; };
}
function route() {
  const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'dashboard';
  $$('.side a.nav').forEach((a) => a.classList.toggle('active', a.dataset.p === page));
  if (ADV_PAGES.some(([p]) => p === page)) { const d = $('#adv-nav'); if (d) d.open = true; }
  $('#side').classList.remove('open');
  const fn = { dashboard, products, categories, vouchers, tables, staff, customers, reports, settings, promos, inventory, audit, backup, attendance, reviews, analytics, system, purchasing }[page] || dashboard;
  $('#main').innerHTML = '<div class="empty"><div class="spinner" style="margin:auto"></div></div>';
  fn($('#main')).catch((e) => { $('#main').innerHTML = `<div class="empty"><div class="ico">⚠️</div>${esc(e.message)}</div>`; });
  scrollTo(0, 0);
}
const head = (title, actions = '') => `<div class="ph"><button class="btn btn-icon menu-btn" onclick="document.getElementById('side').classList.add('open')">☰</button><h1>${title}</h1>${actions}</div>`;

// ================================================================ DASHBOARD
async function dashboard(el) {
  const today = todayStr();
  const [t, y, w, open] = await Promise.all([
    api.get(`/api/admin/reports?from=${today}&to=${today}`), api.get(`/api/admin/reports?from=${dateAdd(today, -1)}&to=${dateAdd(today, -1)}`),
    api.get(`/api/admin/reports?from=${dateAdd(today, -6)}&to=${today}`), api.get('/api/orders?scope=open'),
  ]);
  const s = t.summary; const ys = y.summary;
  const kpi = (l, v, d, sub) => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div>${d !== null ? `<div class="d ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}% vs kemarin</div>` : `<div class="d muted">${sub || ''}</div>`}</div>`;
  const days = [...Array(7)].map((_, i) => dateAdd(today, i - 6));
  const dayMap = Object.fromEntries(w.by_day.map((d) => [d.day, d]));
  const maxD = Math.max(1, ...days.map((d) => dayMap[d]?.total || 0));
  const hours = [...Array(16)].map((_, i) => i + 7);
  const hMap = Object.fromEntries(t.by_hour.map((h) => [h.hour, h]));
  const maxH = Math.max(1, ...hours.map((h) => hMap[h]?.total || 0));
  const top = w.by_item.slice(0, 6); const maxTop = Math.max(1, ...top.map((x) => x.qty));
  const pay = t.by_payment; const maxPay = Math.max(1, ...pay.map((x) => x.total));
  const pending = open.filter((o) => o.status === 'pending').length;
  const unpaid = open.filter((o) => o.payment_status === 'unpaid');
  const hello = new Date().getHours() < 11 ? 'Selamat pagi' : new Date().getHours() < 15 ? 'Selamat siang' : new Date().getHours() < 19 ? 'Selamat sore' : 'Selamat malam';
  el.innerHTML = head(`${hello}, ${esc(A.staff.name.split(' ')[0])} 👋`, `<a class="btn" href="#/products">🍔 Produk</a><a class="btn" href="#/tables">🪑 QR Meja</a><a class="btn btn-primary" href="/pos/">🧾 Buka Kasir</a>`) + `
    <div class="kpis">
      ${kpi('Penjualan hari ini', rp(s.net), pct(s.net, ys.net))}
      ${kpi('Transaksi', fmtNum(s.transactions), pct(s.transactions, ys.transactions))}
      ${kpi('Rata-rata / transaksi', rp(s.avg), null, `${fmtNum(s.items_sold)} item terjual`)}
      ${kpi('Laba kotor (est.)', rp(s.profit), null, `Margin ${s.gross ? Math.round((s.profit / Math.max(1, s.gross - s.discount)) * 100) : 0}%`)}
      ${kpi('Pesanan aktif', fmtNum(open.length), null, `${pending ? `<b style="color:var(--warn)">${pending} perlu konfirmasi</b> · ` : ''}${unpaid.length} belum bayar (${rp(unpaid.reduce((a, o) => a + o.total, 0))})`)}
    </div>
    <div class="cards2">
      <div class="card card-pad"><h3>Penjualan 7 hari terakhir <span class="muted small" style="font-weight:600">· total ${rp(w.summary.net)}</span></h3>
        <div class="bars">${days.map((d) => { const v = dayMap[d]?.total || 0; return `<div class="b"><div class="col ${d === today ? '' : 'dim'}" style="height:${(v / maxD) * 100}%" data-v="${rp(v)}"></div><span>${new Date(d + 'T00:00').toLocaleDateString('id-ID', { weekday: 'short' })}</span></div>`; }).join('')}</div></div>
      <div class="card card-pad"><h3>Menu terlaris (7 hari)</h3>${top.length ? top.map((x) => `<div class="hbar"><div class="t ellipsis">${esc(x.name)}</div><div class="track"><div class="fill" style="width:${(x.qty / maxTop) * 100}%"></div></div><div class="v">${fmtNum(x.qty)} terjual</div></div>`).join('') : '<div class="empty">Belum ada data</div>'}</div>
    </div>
    <div class="cards2">
      <div class="card card-pad"><h3>Jam ramai hari ini</h3>
        <div class="bars" style="height:150px">${hours.map((h) => { const v = hMap[h]?.total || 0; return `<div class="b"><div class="col" style="height:${(v / maxH) * 100}%" data-v="${rp(v)} · ${hMap[h]?.n || 0} trx"></div><span>${h}</span></div>`; }).join('')}</div></div>
      <div class="card card-pad"><h3>Metode pembayaran hari ini</h3>${pay.length ? pay.map((x) => `<div class="hbar"><div class="t">${esc(x.method)}</div><div class="track"><div class="fill" style="width:${(x.total / maxPay) * 100}%"></div></div><div class="v">${rp(x.total)}</div></div>`).join('') : '<div class="empty">Belum ada pembayaran</div>'}
        ${t.low_stock.length ? `<div class="divider"></div><h3 style="color:var(--warn)">⚠ Stok menipis</h3>${t.low_stock.map((p) => `<div class="row between small" style="padding:4px 0"><span>${esc(p.name)}</span><span class="badge ${p.stock <= 0 ? 'badge-bad' : 'badge-warn'}">${p.stock} tersisa</span></div>`).join('')}` : ''}
      </div>
    </div>`;
}

// ================================================================ PRODUCTS
async function products(el) {
  const [list, cats, ings] = await Promise.all([api.get('/api/admin/products'), api.get('/api/admin/categories'), api.get('/api/admin/ingredients').catch(() => [])]);
  A.categories = cats; A.ingredients = ings;
  let q = ''; let cf = 'all';
  el.innerHTML = head('Produk', `<button class="btn btn-primary" id="add">＋ Tambah Produk</button>`) + `
    <div class="row wrap" style="margin-bottom:14px"><input class="input" id="pq" placeholder="Cari produk…" style="max-width:280px">
      <select class="input" id="pc" style="max-width:220px"><option value="all">Semua kategori</option>${cats.map((c) => `<option value="${c.id}">${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select>
      <div class="grow"></div><span class="muted">${list.length} produk</span></div>
    <div class="card tbl-wrap" id="pt"></div>`;
  const draw = () => {
    const rows = list.filter((p) => (cf === 'all' || String(p.category_id) === cf) && (!q || p.name.toLowerCase().includes(q)));
    $('#pt').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th></th><th>Produk</th><th>Kategori</th><th class="num">Harga</th><th class="num">Margin</th><th>Stok</th><th>Station</th><th>Tersedia</th><th></th></tr></thead><tbody>
      ${rows.map((p) => { const c = cats.find((x) => x.id === p.category_id); const mg = p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : 0; return `<tr>
        <td style="width:56px">${thumb(p, 44)}</td><td><b>${esc(p.name)}</b> ${p.recommended ? '⭐' : ''}<div class="muted small">${p.options.length ? p.options.map((g) => esc(g.name)).join(', ') : 'Tanpa varian'}${p.sku ? ' · ' + esc(p.sku) : ''}</div></td>
        <td>${c ? esc(c.icon + ' ' + c.name) : '<span class="muted">-</span>'}</td><td class="num"><b>${rp(p.price)}</b></td>
        <td class="num">${p.cost ? `<span class="${mg >= 50 ? 'up' : mg < 25 ? 'down' : ''}">${mg}%</span>` : '<span class="muted">-</span>'}</td>
        <td>${p.track_stock ? `<span class="badge ${p.stock <= 0 ? 'badge-bad' : p.stock <= 5 ? 'badge-warn' : 'badge-ok'}">${p.stock}</span>` : '<span class="muted small">∞</span>'}</td>
        <td class="small">${STATIONS[p.station] || p.station}</td>
        <td><label class="switch"><input type="checkbox" data-av="${p.id}" ${p.available ? 'checked' : ''}><span></span></label></td>
        <td style="white-space:nowrap"><button class="btn btn-sm" data-ed="${p.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-del="${p.id}">🗑</button></td></tr>`; }).join('')}</tbody></table>`
      : '<div class="empty"><div class="ico">🍽️</div>Belum ada produk</div>';
    $$('[data-av]').forEach((x) => (x.onchange = async () => { try { await api.put('/api/admin/products/' + x.dataset.av, { available: x.checked }); list.find((p) => p.id === +x.dataset.av).available = x.checked ? 1 : 0; toast(x.checked ? 'Produk tersedia' : 'Produk ditandai habis', 'ok'); } catch (e) { toast(e.message, 'bad'); } }));
    $$('[data-ed]').forEach((b) => (b.onclick = () => productEditor(list.find((p) => p.id === +b.dataset.ed), () => route())));
    $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Hapus produk ini? Riwayat penjualan tetap tersimpan.', { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/products/' + b.dataset.del); toast('Produk dihapus', 'ok'); route(); } }));
  };
  $('#pq').oninput = (e) => { q = e.target.value.toLowerCase(); draw(); };
  $('#pc').onchange = (e) => { cf = e.target.value; draw(); };
  $('#add').onclick = () => productEditor(null, () => route());
  draw();
}
const OPT_TEMPLATES = {
  'Suhu': { name: 'Suhu', required: true, multi: false, choices: [{ name: 'Iced', price: 0 }, { name: 'Hot', price: 0 }] },
  'Ukuran': { name: 'Ukuran', required: true, multi: false, choices: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 5000 }] },
  'Gula': { name: 'Gula', required: false, multi: false, choices: [{ name: 'Normal', price: 0 }, { name: 'Less sugar', price: 0 }, { name: 'No sugar', price: 0 }] },
  'Level pedas': { name: 'Level Pedas', required: true, multi: false, choices: ['Tidak pedas', 'Sedang', 'Pedas', 'Extra pedas'].map((n) => ({ name: n, price: 0 })) },
  'Topping': { name: 'Topping', required: false, multi: true, choices: [{ name: 'Keju', price: 5000 }, { name: 'Telur', price: 5000 }] },
};
function productEditor(p, done) {
  const d = p ? JSON.parse(JSON.stringify(p)) : { name: '', category_id: A.categories[0]?.id || null, price: 0, cost: 0, description: '', emoji: '🍽️', image: '', sku: '', station: 'kitchen', recommended: 0, track_stock: 0, stock: 0, available: 1, options: [] };
  const m = openModal({
    title: p ? 'Edit Produk' : 'Produk Baru', size: 'xwide',
    body: `<div class="grid-2" style="grid-template-columns:1.1fr 1fr;gap:20px">
      <div class="col" style="gap:12px">
        <div class="row" style="gap:12px;align-items:flex-end">
          <div id="pv">${thumb(d, 76)}</div>
          <div class="col grow" style="gap:6px"><label class="label">Foto / Emoji</label>
            <div class="row"><input class="input" id="f-emoji" value="${esc(d.emoji)}" style="width:70px;text-align:center;font-size:20px" maxlength="4">
            <label class="btn btn-sm">📷 Upload foto<input type="file" accept="image/*" id="f-file" hidden></label>${d.image ? '<button class="btn btn-sm btn-ghost" id="f-rmimg">Hapus foto</button>' : ''}</div></div>
        </div>
        <div class="field"><label>Nama produk *</label><input class="input" id="f-name" value="${esc(d.name)}" autofocus></div>
        <div class="grid-2"><div class="field"><label>Kategori</label><select class="input" id="f-cat"><option value="">Tanpa kategori</option>${A.categories.map((c) => `<option value="${c.id}" ${c.id === d.category_id ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>SKU / Kode</label><input class="input" id="f-sku" value="${esc(d.sku)}"></div></div>
        <div class="grid-2"><div class="field"><label>Harga jual *</label><div class="input-group"><span class="prefix">Rp</span><input class="input tnum" id="f-price" inputmode="numeric" value="${fmtNum(d.price)}"></div></div>
          <div class="field"><label>Harga modal (HPP)</label><div class="input-group"><span class="prefix">Rp</span><input class="input tnum" id="f-cost" inputmode="numeric" value="${fmtNum(d.cost)}"></div></div></div>
        <div class="field"><label>Deskripsi <span class="muted">(tampil di menu online)</span></label><textarea class="input" id="f-desc" rows="2">${esc(d.description)}</textarea></div>
        <details ${d.name_en || d.description_en ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:700">🇬🇧 Versi bahasa Inggris (menu turis)</summary>
          <div class="col" style="margin-top:8px"><input class="input" id="f-name-en" value="${esc(d.name_en || '')}" placeholder="Name in English"><textarea class="input" id="f-desc-en" rows="2" placeholder="Description in English">${esc(d.description_en || '')}</textarea></div></details>
        <div class="field"><label>Dikirim ke</label><select class="input" id="f-st">${Object.entries(STATIONS).map(([k, v]) => `<option value="${k}" ${d.station === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="toggle-row"><div><b>⭐ Rekomendasi</b><div class="muted small">Tampil di bagian atas menu online & tab Favorit kasir</div></div><label class="switch"><input type="checkbox" id="f-rec" ${d.recommended ? 'checked' : ''}><span></span></label></div>
        <div class="toggle-row"><div><b>Lacak stok</b><div class="muted small">Otomatis “Habis” saat stok 0</div></div><div class="row"><input class="input tnum" id="f-stock" style="width:90px" value="${d.stock}" ${d.track_stock ? '' : 'disabled'}><label class="switch"><input type="checkbox" id="f-track" ${d.track_stock ? 'checked' : ''}><span></span></label></div></div>
      </div>
      <div>
        <div class="row between" style="margin-bottom:8px"><b>Varian & Add-on</b><button class="btn btn-sm btn-soft" id="g-add">＋ Grup</button></div>
        <div class="row wrap" style="gap:6px;margin-bottom:10px"><span class="muted small">Template:</span>${Object.keys(OPT_TEMPLATES).map((k) => `<button class="chip" style="height:28px;font-size:12px" data-tpl="${k}">${k}</button>`).join('')}</div>
        <div id="groups"></div>
        <div class="divider" style="margin:16px 0"></div>
        <div class="row between" style="margin-bottom:6px"><b>🧪 Resep (bahan baku per porsi)</b><button class="btn btn-sm btn-soft" id="r-add">＋ Bahan</button></div>
        <div class="muted small" style="margin-bottom:8px">Stok bahan berkurang otomatis tiap terjual & HPP dihitung dari harga bahan. <a href="#/inventory">Kelola bahan →</a></div>
        <div id="recipe"></div>
      </div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="f-save">Simpan Produk</button>',
    onMount: (el) => {
      const money = (id) => { const i = $(id, el); i.oninput = () => { const n = num(i.value); i.value = n ? fmtNum(n) : ''; }; };
      money('#f-price'); money('#f-cost');
      const drawThumb = () => { $('#pv', el).innerHTML = thumb(d, 76); };
      $('#f-emoji', el).oninput = (e) => { d.emoji = e.target.value; drawThumb(); };
      $('#f-file', el).onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try { const data = await resizeImage(f, 600); const r = await api.post('/api/admin/upload', { data }); d.image = r.url; drawThumb(); toast('Foto terunggah', 'ok'); } catch (x) { toast(x.message || 'Gagal upload', 'bad'); }
      };
      if ($('#f-rmimg', el)) $('#f-rmimg', el).onclick = () => { d.image = ''; drawThumb(); };
      $('#f-track', el).onchange = (e) => { $('#f-stock', el).disabled = !e.target.checked; };
      const drawGroups = () => {
        $('#groups', el).innerHTML = d.options.length ? d.options.map((g, gi) => `<div class="vgroup" data-gi="${gi}">
          <div class="row"><input class="input" data-k="name" value="${esc(g.name)}" placeholder="Nama grup (mis. Ukuran)" style="height:36px"><button class="btn btn-sm btn-ghost" data-rmg>🗑</button></div>
          <div class="row" style="gap:16px;margin:8px 0 2px" class="small"><label class="row small"><input type="checkbox" data-k="required" ${g.required ? 'checked' : ''}> Wajib dipilih</label><label class="row small"><input type="checkbox" data-k="multi" ${g.multi ? 'checked' : ''}> Boleh pilih banyak</label></div>
          ${g.choices.map((c, ci) => `<div class="vchoice" data-ci="${ci}"><input class="input" data-c="name" value="${esc(c.name)}" placeholder="Pilihan" style="height:36px"><div class="input-group"><span class="prefix" style="font-size:12px">+Rp</span><input class="input tnum" data-c="price" value="${c.price}" style="height:36px;padding-left:44px"></div><button class="btn btn-sm btn-ghost btn-icon" data-rmc>✕</button></div>`).join('')}
          <button class="btn btn-sm btn-ghost" data-addc style="margin-top:6px">＋ Pilihan</button></div>`).join('')
          : '<div class="empty" style="padding:30px 10px;border:1px dashed var(--line);border-radius:12px">Belum ada varian.<br><span class="small">Contoh: Ukuran (Regular/Large), Level pedas, Topping.</span></div>';
        $$('.vgroup', el).forEach((ge) => {
          const g = d.options[+ge.dataset.gi];
          $$('[data-k]', ge).forEach((i) => (i.oninput = i.onchange = () => { g[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; }));
          $$('.vchoice', ge).forEach((ce) => { const c = g.choices[+ce.dataset.ci]; $$('[data-c]', ce).forEach((i) => (i.oninput = () => { c[i.dataset.c] = i.dataset.c === 'price' ? num(i.value) : i.value; })); $('[data-rmc]', ce).onclick = () => { g.choices.splice(+ce.dataset.ci, 1); drawGroups(); }; });
          $('[data-addc]', ge).onclick = () => { g.choices.push({ name: '', price: 0 }); drawGroups(); };
          $('[data-rmg]', ge).onclick = () => { d.options.splice(+ge.dataset.gi, 1); drawGroups(); };
        });
      };
      $('#g-add', el).onclick = () => { d.options.push({ name: '', required: false, multi: false, choices: [{ name: '', price: 0 }] }); drawGroups(); };
      $$('[data-tpl]', el).forEach((b) => (b.onclick = () => { d.options.push(JSON.parse(JSON.stringify(OPT_TEMPLATES[b.dataset.tpl]))); drawGroups(); }));
      drawGroups();
      let recipe = []; let recipeDirty = false;
      const ings = A.ingredients || [];
      const drawRecipe = () => {
        const hpp = recipe.reduce((a, r) => a + r.qty * (ings.find((i) => i.id === r.ingredient_id)?.cost_per_unit || 0), 0);
        $('#recipe', el).innerHTML = (recipe.length ? recipe.map((r, idx) => { const ing = ings.find((i) => i.id === r.ingredient_id); return `<div class="vchoice" data-ri="${idx}" style="grid-template-columns:1fr 110px 36px">
          <select class="input" data-rk="ingredient_id" style="height:36px">${ings.map((i) => `<option value="${i.id}" ${i.id === r.ingredient_id ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select>
          <div class="input-group"><input class="input tnum" data-rk="qty" value="${r.qty}" style="height:36px;padding-right:30px;padding-left:10px"><span class="prefix" style="left:auto;right:8px;font-size:11px">${esc(ing?.unit || '')}</span></div>
          <button class="btn btn-sm btn-ghost btn-icon" data-rr>✕</button></div>`; }).join('') : `<div class="muted small">${ings.length ? 'Belum ada resep.' : 'Belum ada bahan baku — tambahkan di menu Bahan & Stok.'}</div>`)
          + (recipe.length ? `<div class="row between small" style="margin-top:8px"><span class="muted">HPP dari resep</span><b>${rp(hpp)}</b></div>` : '');
        const ci = $('#f-cost', el); if (ci) { ci.disabled = !!recipe.length; if (recipe.length) ci.value = fmtNum(Math.round(hpp)); ci.title = recipe.length ? 'Dihitung otomatis dari resep' : ''; }
        $$('[data-ri]', el).forEach((row) => {
          const r = recipe[+row.dataset.ri];
          $$('[data-rk]', row).forEach((i) => (i.oninput = i.onchange = () => { r[i.dataset.rk] = i.dataset.rk === 'qty' ? Number(i.value.replace(',', '.')) || 0 : +i.value; recipeDirty = true; if (i.tagName === 'SELECT') drawRecipe(); }));
          $('[data-rr]', row).onclick = () => { recipe.splice(+row.dataset.ri, 1); recipeDirty = true; drawRecipe(); };
        });
      };
      $('#r-add', el).onclick = () => { if (!ings.length) return toast('Tambahkan bahan baku dulu di menu Bahan & Stok', 'warn'); recipe.push({ ingredient_id: ings[0].id, qty: 1 }); recipeDirty = true; drawRecipe(); };
      if (p) api.get('/api/admin/recipes/' + p.id).then((r) => { recipe = r.map((x) => ({ ingredient_id: x.ingredient_id, qty: x.qty })); drawRecipe(); }).catch(() => drawRecipe()); else drawRecipe();
      $('#f-save', el).onclick = async () => {
        const options = d.options.map((g) => ({ ...g, name: g.name.trim(), choices: g.choices.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), price: num(c.price) })) })).filter((g) => g.name && g.choices.length);
        const body = { name: $('#f-name', el).value, category_id: $('#f-cat', el).value ? +$('#f-cat', el).value : null, sku: $('#f-sku', el).value, price: num($('#f-price', el).value), cost: num($('#f-cost', el).value),
          description: $('#f-desc', el).value, name_en: $('#f-name-en', el).value, description_en: $('#f-desc-en', el).value, station: $('#f-st', el).value, recommended: $('#f-rec', el).checked, track_stock: $('#f-track', el).checked, stock: num($('#f-stock', el).value),
          emoji: d.emoji || '🍽️', image: d.image || '', options };
        try {
          const saved = p ? await api.put('/api/admin/products/' + p.id, body) : await api.post('/api/admin/products', body);
          if (recipeDirty) await api.put('/api/admin/recipes/' + saved.id, { items: recipe });
          toast('Produk disimpan', 'ok'); m.close(); done();
        }
        catch (e) { toast(e.message, 'bad'); }
      };
    },
  });
}

// ================================================================ CATEGORIES
async function categories(el) {
  const [cats, prods] = await Promise.all([api.get('/api/admin/categories'), api.get('/api/admin/products')]);
  el.innerHTML = head('Kategori', '<button class="btn btn-primary" id="add">＋ Kategori</button>') + `<div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Ikon</th><th>Nama</th><th class="num">Urutan</th><th class="num">Produk</th><th></th></tr></thead><tbody>
    ${cats.map((c) => `<tr><td style="font-size:22px">${esc(c.icon)}</td><td><b>${esc(c.name)}</b>${c.name_en ? ` <span class="muted small">· ${esc(c.name_en)}</span>` : ''}${(c.days || []).length || c.start_time ? ` <span class="badge badge-info">🕘 ${esc([(c.days || []).map((d) => DAY_NAMES[d]).join(', '), c.start_time && c.end_time ? c.start_time + '–' + c.end_time : ''].filter(Boolean).join(' · '))}</span>` : ''}</td><td class="num">${c.sort}</td><td class="num">${prods.filter((p) => p.category_id === c.id).length}</td>
    <td style="text-align:right"><button class="btn btn-sm" data-ed="${c.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-del="${c.id}">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada kategori</td></tr>'}</tbody></table></div>`;
  const edit = (c) => openModal({
    title: c ? 'Edit Kategori' : 'Kategori Baru',
    body: `<div class="grid-3" style="grid-template-columns:80px 1fr 100px"><div class="field"><label>Ikon</label><input class="input" id="c-icon" value="${esc(c?.icon || '🍽️')}" style="text-align:center;font-size:20px"></div>
      <div class="field"><label>Nama</label><input class="input" id="c-name" value="${esc(c?.name || '')}" autofocus></div><div class="field"><label>Urutan</label><input class="input" id="c-sort" value="${c?.sort ?? cats.length}"></div></div>
      <div class="field" style="margin-top:12px"><label>Nama dalam bahasa Inggris <span class="muted">(menu turis)</span></label><input class="input" id="c-en" value="${esc(c?.name_en || '')}" placeholder="mis. Breakfast"></div>
      <div class="divider"></div><b>🕘 Jadwal tersedia</b> <span class="muted small">— kosongkan = selalu tersedia. Cocok untuk menu sarapan / makan siang.</span>
      <div class="row wrap" id="c-days" style="margin:10px 0">${DAY_NAMES.map((n, i) => `<button class="chip ${(c?.days || []).includes(i) ? 'active' : ''}" data-d="${i}" style="height:32px">${n}</button>`).join('')}</div>
      <div class="grid-2"><div class="field"><label>Jam mulai</label><input type="time" class="input" id="c-st" value="${esc(c?.start_time || '')}"></div><div class="field"><label>Jam selesai</label><input type="time" class="input" id="c-et" value="${esc(c?.end_time || '')}"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="c-ok">Simpan</button>',
    onMount: (m, h) => { $$('#c-days [data-d]', m).forEach((x) => (x.onclick = () => x.classList.toggle('active'))); $('#c-ok', m).onclick = async () => { const b = { icon: $('#c-icon', m).value, name: $('#c-name', m).value, sort: num($('#c-sort', m).value),
      name_en: $('#c-en', m).value, days: $$('#c-days .active', m).map((x) => +x.dataset.d), start_time: $('#c-st', m).value, end_time: $('#c-et', m).value };
      if (!!b.start_time !== !!b.end_time) return toast('Isi jam mulai & selesai, atau kosongkan keduanya', 'warn'); try { c ? await api.put('/api/admin/categories/' + c.id, b) : await api.post('/api/admin/categories', b); h.close(); route(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
  $('#add').onclick = () => edit(null);
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(cats.find((c) => c.id === +b.dataset.ed))));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Hapus kategori? Produk di dalamnya menjadi “Tanpa kategori”.', { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/categories/' + b.dataset.del); route(); } }));
}

// ================================================================ VOUCHERS
async function vouchers(el) {
  const list = await api.get('/api/admin/vouchers');
  const desc = (v) => (v.type === 'percent' ? `${v.value}%${v.max_discount ? ` (maks ${rp(v.max_discount)})` : ''}` : rp(v.value));
  el.innerHTML = head('Voucher & Promo', '<button class="btn btn-primary" id="add">＋ Voucher</button>') + `<div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Potongan</th><th>Min. belanja</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((v) => `<tr><td><b style="font-family:monospace;font-size:15px">${esc(v.code)}</b></td><td>${desc(v)}</td><td>${v.min_spend ? rp(v.min_spend) : '-'}</td><td>${v.active ? '<span class="badge badge-ok">Aktif</span>' : '<span class="badge">Nonaktif</span>'}</td>
    <td style="text-align:right"><button class="btn btn-sm" data-ed="${v.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-del="${v.id}">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada voucher</td></tr>'}</tbody></table></div>
    <p class="muted small" style="margin-top:12px">💡 Kasir memasukkan kode voucher melalui tombol “Diskon” di keranjang. Diskon manual (persen/nominal) juga tersedia.</p>`;
  const edit = (v) => openModal({
    title: v ? 'Edit Voucher' : 'Voucher Baru',
    body: `<div class="col" style="gap:12px"><div class="field"><label>Kode</label><input class="input" id="v-code" value="${esc(v?.code || '')}" style="text-transform:uppercase" placeholder="MISAL: HEMAT20" autofocus></div>
      <div class="grid-2"><div class="field"><label>Jenis</label><select class="input" id="v-type"><option value="percent" ${v?.type === 'percent' ? 'selected' : ''}>Persen (%)</option><option value="amount" ${v?.type === 'amount' ? 'selected' : ''}>Nominal (Rp)</option></select></div>
      <div class="field"><label>Nilai</label><input class="input" id="v-val" value="${v?.value || ''}" inputmode="numeric"></div></div>
      <div class="grid-2"><div class="field"><label>Min. belanja (Rp)</label><input class="input" id="v-min" value="${v?.min_spend || 0}" inputmode="numeric"></div>
      <div class="field"><label>Maks. potongan (Rp, 0 = tanpa batas)</label><input class="input" id="v-max" value="${v?.max_discount || 0}" inputmode="numeric"></div></div>
      <label class="row"><input type="checkbox" id="v-act" ${!v || v.active ? 'checked' : ''}> Aktif</label></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="v-ok">Simpan</button>',
    onMount: (m, h) => { $('#v-ok', m).onclick = async () => { const b = { code: $('#v-code', m).value, type: $('#v-type', m).value, value: num($('#v-val', m).value), min_spend: num($('#v-min', m).value), max_discount: num($('#v-max', m).value), active: $('#v-act', m).checked }; try { v ? await api.put('/api/admin/vouchers/' + v.id, b) : await api.post('/api/admin/vouchers', b); h.close(); route(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
  $('#add').onclick = () => edit(null);
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(list.find((x) => x.id === +b.dataset.ed))));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Hapus voucher ini?', { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/vouchers/' + b.dataset.del); route(); } }));
}

// ================================================================ TABLES & QR
async function tables(el) {
  const r = await api.get('/api/admin/table-links');
  const qr = (u) => `/api/qr?text=${encodeURIComponent(u)}`;
  const local = /localhost|127\.0\.0\.1/.test(r.base);
  el.innerHTML = head('Meja & QR Order', '<button class="btn" id="poster">🪧 Poster meja</button><button class="btn" id="print">🖨 Cetak semua QR</button><button class="btn btn-primary" id="add">＋ Meja</button>') + `
    <div class="card card-pad" style="margin-bottom:14px;${local ? 'border-color:var(--warn);background:var(--warn-50)' : ''}">
      <b>🔗 Alamat QR: <span style="font-family:monospace">${esc(r.base)}</span></b>
      <div class="muted small" style="margin-top:4px">${local ? '⚠ Alamat ini hanya bisa dibuka dari komputer ini. ' : ''}Pelanggan harus terhubung ke WiFi yang sama, atau set <b>URL publik</b> (domain/hosting) di <a href="#/settings">Pengaturan</a> agar bisa diakses dari internet.</div>
    </div>
    <div class="qrgrid">
      <div class="card qrcard" style="border-style:dashed"><b>🛍 Takeaway / Umum</b><img src="${qr(r.takeaway)}" alt="QR"><div class="muted small ellipsis">${esc(r.takeaway)}</div>
        <div class="row" style="justify-content:center;margin-top:8px"><a class="btn btn-sm" href="${esc(r.takeaway)}" target="_blank">Buka</a><button class="btn btn-sm" data-copy="${esc(r.takeaway)}">Salin link</button></div></div>
      ${r.tables.map((t) => `<div class="card qrcard"><div class="row between"><b>🪑 ${esc(t.name)}</b><span class="badge">${esc(t.area)} · ${t.seats} kursi</span></div><img src="${qr(t.url)}" alt="QR ${esc(t.name)}" loading="lazy">
        <div class="row wrap" style="justify-content:center;margin-top:4px;gap:6px"><a class="btn btn-sm" href="${esc(t.url)}" target="_blank">Buka</a><button class="btn btn-sm" data-copy="${esc(t.url)}">Salin</button><button class="btn btn-sm" data-ed="${t.id}">Edit</button><button class="btn btn-sm btn-ghost" data-del="${t.id}">🗑</button></div></div>`).join('')}
    </div>`;
  const edit = (t) => openModal({
    title: t ? 'Edit Meja' : 'Meja Baru',
    body: `<div class="grid-3"><div class="field"><label>Nama</label><input class="input" id="t-name" value="${esc(t?.name || 'Meja ' + (r.tables.length + 1))}" autofocus></div>
      <div class="field"><label>Area</label><input class="input" id="t-area" value="${esc(t?.area || 'Indoor')}" list="areas"><datalist id="areas">${[...new Set(r.tables.map((x) => x.area))].map((a) => `<option value="${esc(a)}">`).join('')}</datalist></div>
      <div class="field"><label>Kursi</label><input class="input" id="t-seats" value="${t?.seats || 4}" inputmode="numeric"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="t-ok">Simpan</button>',
    onMount: (m, h) => { $('#t-ok', m).onclick = async () => { const b = { name: $('#t-name', m).value, area: $('#t-area', m).value, seats: num($('#t-seats', m).value) }; try { t ? await api.put('/api/admin/tables/' + t.id, b) : await api.post('/api/admin/tables', b); h.close(); route(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
  $('#add').onclick = () => edit(null);
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(r.tables.find((x) => x.id === +b.dataset.ed))));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Hapus meja ini? QR lama tidak akan berlaku lagi.', { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/tables/' + b.dataset.del); route(); } }));
  $$('[data-copy]').forEach((b) => (b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('Link disalin', 'ok')).catch(() => prompt('Salin link:', b.dataset.copy)); }));
  $('#poster').onclick = () => qrPosters(r);
  $('#print').onclick = () => printHTML(`<div class="print-qr">${[{ name: 'Takeaway', url: r.takeaway }, ...r.tables].map((t) => `<div class="pq"><div style="font-size:14pt;font-weight:800">${esc(A.settings.store_name)}</div><img src="${qr(t.url)}"><div style="font-size:22pt;font-weight:800">${esc(t.name)}</div><div style="font-size:11pt">Scan untuk lihat menu & pesan 📱</div></div>`).join('')}</div>`);
}

// ================================================================ STAFF
async function staff(el) {
  const list = await api.get('/api/admin/staff');
  el.innerHTML = head('Staf & Akses', '<button class="btn btn-primary" id="add">＋ Staf</button>') + `<div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>Peran</th><th>Akses</th><th></th></tr></thead><tbody>
    ${list.map((s) => `<tr><td><b>${esc(s.name)}</b>${s.id === A.staff.id ? ' <span class="badge badge-brand">Anda</span>' : ''}</td><td>${esc(s.role_label || s.role)}</td>
    <td class="small muted">${{ owner: 'Semua fitur + laporan + pengaturan', admin: 'Semua fitur + laporan', cashier: 'Kasir, pesanan, shift', waiter: 'Kasir (input pesanan)', kitchen: 'Layar dapur' }[s.role] || ''}</td>
    <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-ed="${s.id}">Edit</button> ${s.id !== A.staff.id ? `<button class="btn btn-sm btn-ghost" data-lo="${s.id}" title="Keluarkan dari semua perangkat">⏻</button> <button class="btn btn-sm btn-ghost" data-del="${s.id}">🗑</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small" style="margin-top:12px">🔐 Setiap staf login dengan PIN unik 4–6 digit. Semua transaksi tercatat atas nama staf yang login. Tombol ⏻ mengeluarkan staf dari semua perangkat (mis. HP hilang / staf berhenti).</p>`;
  $$('[data-lo]').forEach((b) => (b.onclick = async () => {
    const s = list.find((x) => x.id === +b.dataset.lo);
    if (!(await confirmDialog(`Keluarkan <b>${esc(s.name)}</b> dari semua perangkat? Staf harus login ulang dengan PIN.`, { ok: 'Keluarkan', danger: true }))) return;
    const r = await api.post(`/api/admin/staff/${s.id}/logout-all`); toast(`${r.revoked} perangkat dikeluarkan`, 'ok');
  }));
  const edit = (s) => openModal({
    title: s ? 'Edit Staf' : 'Staf Baru',
    body: `<div class="col" style="gap:12px"><div class="field"><label>Nama</label><input class="input" id="s-name" value="${esc(s?.name || '')}" autofocus></div>
      <div class="field"><label>Peran</label><select class="input" id="s-role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${s?.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>PIN ${s ? '<span class="muted">(kosongkan jika tidak diubah)</span>' : ''}</label><input class="input" id="s-pin" inputmode="numeric" maxlength="6" placeholder="4–6 digit" type="password"></div></div>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="s-ok">Simpan</button>',
    onMount: (m, h) => { $('#s-ok', m).onclick = async () => { const b = { name: $('#s-name', m).value, role: $('#s-role', m).value }; const pin = $('#s-pin', m).value; if (pin) b.pin = pin; try { s ? await api.put('/api/admin/staff/' + s.id, b) : await api.post('/api/admin/staff', b); h.close(); toast('Staf disimpan', 'ok'); route(); } catch (e) { toast(e.message, 'bad'); } }; },
  });
  $('#add').onclick = () => edit(null);
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(list.find((x) => x.id === +b.dataset.ed))));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Nonaktifkan staf ini? PIN-nya tidak bisa dipakai lagi.', { danger: true, ok: 'Nonaktifkan' })) { try { await api.del('/api/admin/staff/' + b.dataset.del); route(); } catch (e) { toast(e.message, 'bad'); } } }));
}

// ================================================================ CUSTOMERS
async function customers(el) {
  const list = await api.get('/api/admin/customers');
  el.innerHTML = head('Pelanggan', '<button class="btn" id="csv">⬇ Export CSV</button>') + `
    <div class="kpis"><div class="card kpi"><div class="l">Total pelanggan</div><div class="v">${fmtNum(list.length)}</div></div>
      <div class="card kpi"><div class="l">Pelanggan setia (≥3x)</div><div class="v">${fmtNum(list.filter((c) => c.visits >= 3).length)}</div></div>
      <div class="card kpi"><div class="l">Total poin beredar</div><div class="v">${fmtNum(list.reduce((a, c) => a + c.points, 0))}</div></div></div>
    <input class="input" id="cq" placeholder="Cari nama / no. HP" style="max-width:300px;margin-bottom:12px">
    <div class="card tbl-wrap" id="ct"></div>
    <p class="muted small" style="margin-top:12px">⭐ Pelanggan otomatis tercatat saat kasir/pelanggan mengisi no. WhatsApp. 1 poin per ${rp(A.settings.points_per_amount)} belanja.</p>`;
  const draw = (q = '') => {
    const rows = list.filter((c) => !q || (c.name || '').toLowerCase().includes(q) || c.phone.includes(q));
    $('#ct').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>Nama</th><th>No. HP</th><th class="num">Kunjungan</th><th class="num">Poin</th><th class="num">Saldo</th><th class="num">Total belanja</th><th>Terakhir</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr><td><b>${esc(c.name)}</b>${c.visits >= 5 ? ' <span class="badge badge-warn">VIP</span>' : ''}</td><td>${esc(c.phone)}</td><td class="num">${c.visits}</td><td class="num">${fmtNum(c.points)}</td><td class="num">${c.balance ? `<b style="color:var(--brand)">${rp(c.balance)}</b>` : '<span class="muted">-</span>'}</td><td class="num"><b>${rp(c.total_spent)}</b></td><td class="small">${fmtDateTime(c.last_visit)}</td>
      <td style="white-space:nowrap"><button class="btn btn-sm" data-bal="${esc(c.phone)}">👛 Saldo</button> <a class="btn btn-sm" target="_blank" href="https://wa.me/${c.phone.replace(/^0/, '62')}">💬 WA</a></td></tr>`).join('')}</tbody></table>` : '<div class="empty"><div class="ico">⭐</div>Belum ada pelanggan</div>';
  };
  $('#cq').oninput = (e) => draw(e.target.value.toLowerCase());
  $('#ct').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bal]'); if (!b) return;
    const c = await api.get('/api/customers/' + encodeURIComponent(b.dataset.bal) + '/balance');
    const T = { topup: ['Top-up', 'up'], pay: ['Bayar', 'down'], refund: ['Refund', 'up'], adjust: ['Penyesuaian', ''] };
    openModal({ title: `👛 Saldo ${esc(c.name)}`, size: 'wide',
      body: `<div class="kpis"><div class="card kpi"><div class="l">Saldo sekarang</div><div class="v">${rp(c.balance)}</div></div><div class="card kpi"><div class="l">Poin</div><div class="v">${fmtNum(c.points)}</div></div></div>
        <div class="card tbl-wrap">${c.moves.length ? `<table class="tbl"><thead><tr><th>Waktu</th><th>Jenis</th><th>Keterangan</th><th class="num">Nominal</th></tr></thead><tbody>${c.moves.map((m) => `<tr><td class="small">${fmtDateTime(m.created_at)}</td><td>${T[m.type]?.[0] || m.type}</td><td class="small">${esc([m.method, m.order_code ? '#' + m.order_code : '', m.staff_name, m.note].filter(Boolean).join(' · '))}</td><td class="num"><b class="${m.amount < 0 ? 'down' : 'up'}">${m.amount > 0 ? '+' : ''}${rp(m.amount)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Belum ada riwayat saldo</div>'}</div>
        <p class="muted small">Top-up saldo dilakukan dari Kasir (form pelanggan › 👛 Top-up).</p>` });
  });
  $('#csv').onclick = () => downloadCSV('pelanggan.csv', [['Nama', 'HP', 'Kunjungan', 'Poin', 'Total belanja', 'Terakhir'], ...list.map((c) => [c.name, c.phone, c.visits, c.points, c.total_spent, c.last_visit])]);
  draw();
}

// ================================================================ REPORTS
const RANGES = { today: 'Hari ini', yesterday: 'Kemarin', d7: '7 hari', d30: '30 hari', month: 'Bulan ini' };
function rangeOf(k) {
  const t = todayStr();
  if (k === 'yesterday') return [dateAdd(t, -1), dateAdd(t, -1)];
  if (k === 'd7') return [dateAdd(t, -6), t];
  if (k === 'd30') return [dateAdd(t, -29), t];
  if (k === 'month') return [t.slice(0, 8) + '01', t];
  return [t, t];
}
async function reports(el) {
  const st = reports.st || (reports.st = { range: 'today', from: todayStr(), to: todayStr(), tab: 'items' });
  const r = await api.get(`/api/admin/reports?from=${st.from}&to=${st.to}`);
  const s = r.summary;
  const tile = (l, v, cls = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v ${cls}" style="font-size:20px">${v}</div></div>`;
  const TABS = { pnl: '💰 Laba Rugi', items: 'Per Produk', category: 'Per Kategori', payment: 'Pembayaran', staff: 'Per Kasir', type: 'Tipe Pesanan', trx: 'Transaksi', shifts: 'Shift' };
  el.innerHTML = head('Laporan Penjualan', '<button class="btn" id="csv">⬇ Export CSV</button>') + `
    <div class="row wrap" style="margin-bottom:14px"><div class="seg" id="rg">${Object.entries(RANGES).map(([k, v]) => `<button data-r="${k}" class="${st.range === k ? 'active' : ''}">${v}</button>`).join('')}</div>
      <input type="date" class="input" id="rf" value="${st.from}" style="width:auto"><span class="muted">s/d</span><input type="date" class="input" id="rt" value="${st.to}" style="width:auto"></div>
    <div class="kpis">${tile('Penjualan bersih', rp(s.net))}${tile('Penjualan kotor', rp(s.gross))}${tile('Diskon', rp(s.discount), 'down')}${tile('Pajak', rp(s.tax))}${tile('Service', rp(s.service))}${s.delivery ? tile('Ongkir', rp(s.delivery)) : ''}${s.tips ? tile('Tip', rp(s.tips)) : ''}
      ${tile('HPP (modal)', rp(s.cogs))}${tile('Laba kotor', rp(s.profit), 'up')}${tile('Transaksi', fmtNum(s.transactions))}${tile('Item terjual', fmtNum(s.items_sold))}${tile('Refund', `${r.refunds.n} · ${rp(r.refunds.total)}`)}${tile('Dibatalkan', `${r.cancelled.n} · ${rp(r.cancelled.total)}`)}</div>
    <div class="seg" id="tabs" style="margin-bottom:12px;flex-wrap:wrap">${Object.entries(TABS).map(([k, v]) => `<button data-t="${k}" class="${st.tab === k ? 'active' : ''}">${v}</button>`).join('')}</div>
    <div class="card tbl-wrap" id="rtab"><div class="empty"><div class="spinner" style="margin:auto"></div></div></div>`;
  $$('#rg button').forEach((b) => (b.onclick = () => { st.range = b.dataset.r; [st.from, st.to] = rangeOf(st.range); route(); }));
  $('#rf').onchange = (e) => { st.from = e.target.value; st.range = ''; if (st.to < st.from) st.to = st.from; route(); };
  $('#rt').onchange = (e) => { st.to = e.target.value; st.range = ''; route(); };
  $$('#tabs button').forEach((b) => (b.onclick = () => { st.tab = b.dataset.t; route(); }));
  let csv = [];
  const table = (heads, rows) => (rows.length ? `<table class="tbl"><thead><tr>${heads.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c, i) => `<td class="${i ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="empty">Tidak ada data di periode ini</div>');
  let html = '';
  if (st.tab === 'items') { html = table(['Produk', 'Qty', 'Penjualan', 'HPP', 'Laba'], r.by_item.map((x) => [esc(x.name), fmtNum(x.qty), rp(x.revenue), rp(x.cogs), rp(x.revenue - x.cogs)])); csv = [['Produk', 'Qty', 'Penjualan', 'HPP', 'Laba'], ...r.by_item.map((x) => [x.name, x.qty, x.revenue, x.cogs, x.revenue - x.cogs])]; }
  if (st.tab === 'category') { html = table(['Kategori', 'Qty', 'Penjualan'], r.by_category.map((x) => [esc(x.name), fmtNum(x.qty), rp(x.revenue)])); csv = [['Kategori', 'Qty', 'Penjualan'], ...r.by_category.map((x) => [x.name, x.qty, x.revenue])]; }
  if (st.tab === 'payment') { html = table(['Metode', 'Total'], r.by_payment.map((x) => [esc(x.method), rp(x.total)])); csv = [['Metode', 'Total'], ...r.by_payment.map((x) => [x.method, x.total])]; }
  if (st.tab === 'staff') { html = table(['Kasir', 'Transaksi', 'Penjualan'], r.by_staff.map((x) => [esc(x.name), x.n, rp(x.total)])); csv = [['Kasir', 'Transaksi', 'Penjualan'], ...r.by_staff.map((x) => [x.name, x.n, x.total])]; }
  if (st.tab === 'type') { const lbl = (x) => `${ORDER_TYPE[x.type] || x.type} · ${x.source === 'self' ? '📱 Self-order' : '🧾 Kasir'}`; html = table(['Tipe', 'Transaksi', 'Penjualan'], r.by_type.map((x) => [lbl(x), x.n, rp(x.total)])); csv = [['Tipe', 'Sumber', 'Transaksi', 'Penjualan'], ...r.by_type.map((x) => [x.type, x.source, x.n, x.total])]; }
  if (st.tab === 'trx') {
    const trx = await api.get(`/api/admin/transactions?from=${st.from}&to=${st.to}`);
    html = trx.length ? `<table class="tbl"><thead><tr><th>Waktu</th><th>No.</th><th>Antrian</th><th>Pelanggan</th><th>Kasir</th><th>Metode</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>${trx.map((o) => `<tr><td>${fmtDateTime(o.paid_at)}</td><td><b>${esc(o.code)}</b></td><td>${esc(o.queue_label || '-')}</td><td>${esc(o.customer_name || '-')}</td><td>${esc(o.cashier_name || '-')}</td><td>${esc(o.payment_method)}</td><td>${o.payment_status === 'paid' ? '<span class="badge badge-ok">Lunas</span>' : '<span class="badge badge-warn">Refund</span>'}</td><td class="num"><b>${rp(o.total)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Tidak ada transaksi</div>';
    csv = [['Waktu', 'No', 'Antrian', 'Tipe', 'Meja', 'Pelanggan', 'HP', 'Kasir', 'Metode', 'Status', 'Subtotal', 'Diskon', 'Service', 'Pajak', 'Total', 'Item'], ...trx.map((o) => [o.paid_at, o.code, o.queue_label, o.type, o.table_name, o.customer_name, o.customer_phone, o.cashier_name, o.payment_method, o.payment_status, o.subtotal, o.discount, o.service, o.tax, o.total, o.items.map((i) => `${i.qty}x ${i.name}`).join('; ')])];
  }
  if (st.tab === 'shifts') {
    const sh = await api.get('/api/admin/shifts');
    html = table(['Kasir', 'Buka', 'Tutup', 'Modal', 'Kas seharusnya', 'Kas aktual', 'Selisih'], sh.map((x) => [esc(x.staff_name || '-'), fmtDateTime(x.opened_at), x.closed_at ? fmtDateTime(x.closed_at) : '<span class="badge badge-ok">Aktif</span>', rp(x.opening_cash), x.expected_cash != null ? rp(x.expected_cash) : '-', x.closing_cash != null ? rp(x.closing_cash) : '-',
      x.closing_cash != null ? `<b class="${x.closing_cash - x.expected_cash < 0 ? 'down' : 'up'}">${rp(x.closing_cash - x.expected_cash)}</b>` : '-']));
    csv = [['Kasir', 'Buka', 'Tutup', 'Modal', 'Seharusnya', 'Aktual'], ...sh.map((x) => [x.staff_name, x.opened_at, x.closed_at, x.opening_cash, x.expected_cash, x.closing_cash])];
  }
  if (st.tab === 'pnl') {
    const p = await api.get(`/api/admin/pnl?from=${st.from}&to=${st.to}`);
    const row = (l, v, cls = '', ind = 0) => `<tr><td style="padding-left:${12 + ind * 18}px">${l}</td><td class="num ${cls}">${v}</td></tr>`;
    html = `<table class="tbl"><tbody>
      ${row('<b>Penjualan kotor</b>', rp(p.gross_sales))}${row('Diskon, promo & poin', '−' + rp(p.discounts), 'down', 1)}${row('Service charge', rp(p.service), '', 1)}
      ${row('<b>Pendapatan bersih</b> <span class="muted small">(tanpa pajak ' + rp(p.tax) + ')</span>', '<b>' + rp(p.revenue) + '</b>')}
      ${row('HPP (bahan / modal produk)', '−' + rp(p.cogs), 'down', 1)}
      ${row('<b>Laba kotor</b> <span class="muted small">margin ' + p.gross_margin + '%</span>', '<b>' + rp(p.gross_profit) + '</b>', 'up')}
      ${p.expenses.map((e) => row('Beban: ' + esc(e.category) + ` <span class="muted small">(${e.n}x)</span>`, '−' + rp(e.total), 'down', 1)).join('')}
      ${p.waste ? row('Waste bahan baku', '−' + rp(p.waste), 'down', 1) : ''}
      ${p.other_income.map((e) => row('Pendapatan lain: ' + esc(e.category), '+' + rp(e.total), 'up', 1)).join('')}
      <tr><td style="font-size:16px"><b>LABA BERSIH (estimasi)</b></td><td class="num" style="font-size:18px"><b class="${p.net_profit >= 0 ? 'up' : 'down'}">${rp(p.net_profit)}</b></td></tr>
      </tbody></table><div class="muted small" style="padding:12px">💡 Beban diambil dari kas keluar di shift kasir (kategori “Setoran bank” tidak dihitung beban). Tambahkan HPP/resep produk agar laba akurat.</div>`;
    csv = [['Pos', 'Nilai'], ['Penjualan kotor', p.gross_sales], ['Diskon', -p.discounts], ['Service', p.service], ['Pendapatan bersih', p.revenue], ['HPP', -p.cogs], ['Laba kotor', p.gross_profit],
      ...p.expenses.map((e) => ['Beban ' + e.category, -e.total]), ['Waste', -p.waste], ...p.other_income.map((e) => ['Lain ' + e.category, e.total]), ['Laba bersih', p.net_profit]];
  }
  $('#rtab').innerHTML = html;
  $('#csv').onclick = () => downloadCSV(`laporan-${st.tab}-${st.from}_${st.to}.csv`, csv);
}

// ================================================================ SETTINGS
async function settings(el) {
  await loadSettings();
  const s = A.settings;
  const inp = (k, label, extra = '', hint = '') => `<div class="field"><label>${label}</label><input class="input" data-k="${k}" value="${esc(s[k])}" ${extra}>${hint ? `<span class="muted small">${hint}</span>` : ''}</div>`;
  const tog = (k, label, hint) => `<div class="toggle-row"><div><b>${label}</b><div class="muted small">${hint}</div></div><label class="switch"><input type="checkbox" data-k="${k}" ${s[k] === '1' ? 'checked' : ''}><span></span></label></div>`;
  el.innerHTML = head('Pengaturan', '<button class="btn btn-primary" id="save">💾 Simpan Pengaturan</button>') + `
    <div class="card form-sec"><h3>🏪 Profil Toko</h3><p>Tampil di kasir, struk, dan menu online.</p>
      <div class="grid-2">${inp('store_name', 'Nama toko')}${inp('phone', 'Telepon')}</div>
      <div style="margin-top:12px">${inp('address', 'Alamat')}</div>
      <div class="grid-3" style="margin-top:12px">${inp('logo_emoji', 'Logo (emoji)', 'maxlength="4" style="font-size:20px"')}
        <div class="field"><label>Warna brand</label><input type="color" class="input" data-k="theme_color" value="${esc(s.theme_color)}" style="padding:4px"></div>
        <div class="field"><label>Jenis bisnis</label><select class="input" data-k="business_type">${[['cafe', '☕ Kafe / Coffee shop'], ['resto', '🍽️ Restoran'], ['bakery', '🥐 Bakery / Toko kue'], ['other', '🏪 Kedai / Food court / Lainnya']].map(([k, v]) => `<option value="${k}" ${s.business_type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    </div>
    <div class="card form-sec"><h3>💰 Pajak & Biaya</h3><p>Dihitung otomatis di setiap transaksi.</p>
      <div class="grid-3">${inp('tax_percent', 'Pajak (%)', 'inputmode="decimal"', 'PB1 restoran umumnya 10%')}${inp('tax_label', 'Label pajak')}${inp('service_percent', 'Service charge (%)', 'inputmode="decimal"')}</div>
      <div class="grid-3" style="margin-top:12px"><div class="field"><label>Pembulatan total</label><select class="input" data-k="rounding">${[['0', 'Tanpa pembulatan'], ['100', 'Ke Rp100 terdekat'], ['500', 'Ke Rp500 terdekat'], ['1000', 'Ke Rp1.000 terdekat']].map(([k, v]) => `<option value="${k}" ${s.rounding === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      ${inp('points_per_amount', 'Loyalti: 1 poin tiap belanja (Rp)', 'inputmode="numeric"')}</div>
    </div>
    <div class="card form-sec"><h3>🧾 Struk & Antrian</h3><p>Format struk printer thermal & nomor antrian.</p>
      <div class="grid-3">${inp('receipt_footer', 'Pesan di bawah struk')}<div class="field"><label>Lebar kertas</label><select class="input" data-k="paper_width"><option value="58" ${s.paper_width === '58' ? 'selected' : ''}>58 mm</option><option value="80" ${s.paper_width === '80' ? 'selected' : ''}>80 mm</option></select></div>
      ${inp('queue_prefix', 'Prefix nomor antrian', 'maxlength="3"', 'Contoh: A → A001, A002…')}</div>
      ${tog('tables_enabled', 'Gunakan manajemen meja', 'Matikan untuk bisnis takeaway-only (bakery, kios, retail)')}
    </div>
    <div class="card form-sec"><h3>📱 Self-Order (Menu Online via QR)</h3><p>Pelanggan pesan dari HP — langsung masuk kasir & dapur.</p>
      ${tog('self_order_enabled', 'Aktifkan pemesanan online', 'Pelanggan bisa scan QR meja / takeaway untuk memesan')}
      <div class="toggle-row"><div><b>Alur pesanan masuk</b><div class="muted small">“Konfirmasi kasir” lebih aman; “Langsung ke dapur” lebih cepat</div></div>
        <select class="input" data-k="self_order_mode" style="width:auto"><option value="confirm" ${s.self_order_mode === 'confirm' ? 'selected' : ''}>Konfirmasi kasir dulu</option><option value="auto" ${s.self_order_mode === 'auto' ? 'selected' : ''}>Langsung ke dapur</option></select></div>
      <div style="margin-top:12px">${inp('public_url', 'URL publik (opsional)', 'placeholder="https://order.tokoanda.com"', `Kosongkan untuk memakai alamat jaringan lokal: ${esc(s.lan_urls.join(', ') || '-')}`)}</div>
      ${tog('lang_en', 'Menu bahasa Inggris', 'Tombol 🇬🇧 EN di menu online & kiosk — isi nama EN di produk/kategori')}
      ${tog('review_enabled', 'Ulasan pelanggan', 'Pelanggan bisa memberi bintang & komentar setelah pesanan selesai')}
      <div class="toggle-row"><div><b>🖥 Mode Kiosk</b><div class="muted small">Tablet self-service di counter: pelanggan pesan sendiri, bayar di kasir. Buka link ini di tablet & install ke Home Screen.</div></div>
        <button class="btn btn-sm" id="kiosk-btn" type="button">Tampilkan link kiosk</button></div>
      ${tog('waitlist_enabled', 'Waiting list meja online', 'Tamu ambil nomor antre meja di /antre/ & dipanggil lewat layar antrian')}
      ${tog('reservation_enabled', 'Reservasi online', 'Tamu bisa booking meja untuk tanggal & jam tertentu')}
    </div>
    <div class="card form-sec"><h3>⭐ Loyalti Member</h3><p>Poin otomatis dari no. WhatsApp pelanggan, bisa ditukar jadi potongan.</p>
      <div class="grid-3">${inp('points_value', 'Nilai 1 poin saat ditukar (Rp)', 'inputmode="numeric"', '1 poin = Rp' + fmtNum(s.points_value) + ' · cashback ≈ ' + (s.points_per_amount ? Math.round((+s.points_value / +s.points_per_amount) * 1000) / 10 : 0) + '%')}
        ${inp('tier_silver', '🥈 Silver mulai belanja (Rp)', 'inputmode="numeric"')}${inp('tier_gold', '🥇 Gold mulai belanja (Rp)', 'inputmode="numeric"')}</div>
    </div>
    <div class="card form-sec"><h3>🛵 Pesan-Antar Toko & Pre-Order</h3><p>Pelanggan bisa minta diantar atau memilih jam ambil dari menu online.</p>
      ${tog('delivery_enabled', 'Terima pesan-antar sendiri', 'Pelanggan isi alamat di menu online; kasir bisa pilih Delivery › Langsung')}
      <div class="grid-3" style="margin-top:8px">${inp('delivery_fee', 'Ongkos kirim flat (Rp)', 'inputmode="numeric"')}${inp('delivery_free_min', 'Gratis ongkir mulai belanja (Rp, 0 = tidak ada)', 'inputmode="numeric"')}${inp('delivery_area', 'Area antar', 'placeholder="mis. radius 3 km dari toko"')}</div>
      ${tog('preorder_enabled', 'Pre-order jam ambil', 'Pelanggan takeaway bisa memilih jam ambil; tampil di kasir & layar dapur')}
    </div>
    <div class="card form-sec"><h3>💝 Tip & 📶 WiFi</h3><p>Tip opsional saat pembayaran; info WiFi tampil di menu meja & poster QR.</p>
      ${tog('tip_enabled', 'Aktifkan tip di pembayaran', 'Kasir bisa menambahkan tip 5/10/15% atau nominal; tercatat di laporan & kas shift')}
      <div class="grid-2" style="margin-top:8px">${inp('wifi_name', 'Nama WiFi')}${inp('wifi_pass', 'Kata sandi WiFi')}</div>
    </div>
    <div class="card form-sec"><h3>🛵 Harga Ojek Online</h3><p>Markup otomatis saat kasir memilih pesanan Delivery › GoFood / GrabFood / ShopeeFood (menutup komisi aplikasi). Dibulatkan ke Rp100.</p>
      <div class="grid-3" id="chan">${['gofood', 'grabfood', 'shopeefood'].map((k) => `<div class="field"><label>${{ gofood: 'GoFood', grabfood: 'GrabFood', shopeefood: 'ShopeeFood' }[k]} (+%)</label><input class="input" data-ch="${k}" inputmode="numeric" value="${(() => { try { return JSON.parse(s.channel_markup || '{}')[k] ?? 0; } catch { return 0; } })()}"></div>`).join('')}</div>
      <input type="hidden" data-k="channel_markup" id="chan-val" value="${esc(s.channel_markup || '{}')}">
    </div>
    <div class="card form-sec"><h3>📊 Ringkasan Harian</h3><p>Notifikasi ringkasan penjualan ke HP pemilik/manajer setiap hari (aktifkan notifikasi di App Owner).</p>
      <div class="row wrap"><div class="field"><label>Jam kirim</label><input type="time" class="input" data-k="daily_report_time" value="${esc(s.daily_report_time || '22:00')}" style="width:auto"></div>
        <button class="btn" id="daily-prev" type="button" style="align-self:flex-end">👁 Lihat ringkasan hari ini</button></div>
    </div>
    <div class="card form-sec"><h3>💳 QRIS Statis</h3><p>Ditampilkan di kasir & layar pelanggan saat metode QRIS dipilih.</p>
      <div class="row" style="gap:16px"><div id="qris-prev" class="qris-prev">${s.qris_image ? `<img src="${esc(s.qris_image)}" alt="QRIS">` : '<span class="muted small">Belum ada</span>'}</div>
        <div class="col"><label class="btn">📷 Upload gambar QRIS<input type="file" accept="image/*" id="qris-file" hidden></label>${s.qris_image ? '<button class="btn btn-ghost" id="qris-rm">Hapus</button>' : ''}</div>
        <input type="hidden" data-k="qris_image" id="qris-val" value="${esc(s.qris_image)}"></div>
    </div>
    <div class="card form-sec"><h3>🖨 Printer Thermal Jaringan</h3><p>Printer LAN/WiFi (port 9100, ESC/POS). Tiket dapur tercetak otomatis per station, struk & buka laci kas dari kasir.</p>
      <div id="printers"></div><input type="hidden" data-k="printers" id="printers-val" value="${esc(s.printers || '[]')}">
      <button class="btn btn-sm btn-soft" id="pr-add" style="margin-top:8px">＋ Tambah printer</button>
    </div>
    <div class="card form-sec"><h3>🛡️ Keamanan & Kontrol Kasir</h3><p>Cegah kecurangan: aksi sensitif kasir wajib disetujui PIN pemilik/manajer & tercatat di Log Aktivitas.</p>
      ${tog('approval_required', 'Wajib PIN manajer', 'Untuk void item yang sudah ke dapur, batal pesanan, kas keluar, & diskon besar (refund selalu wajib)')}
      <div class="grid-3" style="margin-top:8px">${inp('approval_discount_pct', 'Diskon manual di atas (%) butuh PIN', 'inputmode="numeric"')}${inp('backup_keep', 'Simpan backup otomatis (hari)', 'inputmode="numeric"')}</div>
      ${tog('inventory_autosoldout', 'Menu habis otomatis bila bahan baku kurang', 'Berdasarkan resep produk di menu Bahan & Stok')}
    </div>`;
  // ---- channel, kiosk, ringkasan
  $$('#chan [data-ch]').forEach((i) => (i.oninput = () => { const o = {}; $$('#chan [data-ch]').forEach((x) => { o[x.dataset.ch] = Math.max(0, Math.min(100, num(x.value))); }); $('#chan-val').value = JSON.stringify(o); }));
  $('#kiosk-btn').onclick = async () => {
    const show = async (k) => {
      const url = `${(s.public_url || location.origin).replace(/\/+$/, '')}/kiosk/?k=${k}`;
      openModal({ title: '🖥 Link Mode Kiosk', body: `<div class="center"><img src="/api/qr?text=${encodeURIComponent(url)}" style="width:200px;margin:0 auto;background:#fff;padding:8px;border-radius:12px"><div class="small" style="word-break:break-all;margin-top:8px;font-family:monospace">${esc(url)}</div></div>
        <p class="muted small">Scan dengan tablet kiosk. Link ini rahasia — siapa pun yang punya link bisa membuat pesanan tanpa batas. Ganti link bila tablet hilang.</p>`,
        foot: '<button class="btn btn-ghost" id="k-reset" style="color:var(--bad)">Ganti link</button><div class="grow"></div><button class="btn" id="k-copy">Salin</button><a class="btn btn-primary" href="' + url + '" target="_blank">Buka</a>',
        onMount: (el, m) => {
          $('#k-copy', el).onclick = () => navigator.clipboard?.writeText(url).then(() => toast('Link disalin', 'ok'));
          $('#k-reset', el).onclick = async () => { if (!(await confirmDialog('Ganti link kiosk? Tablet lama harus membuka link baru.', { danger: true, ok: 'Ganti' }))) return; const r = await api.post('/api/admin/kiosk/reset'); m.close(); show(r.key); };
        } });
    };
    show((await api.get('/api/admin/kiosk')).key);
  };
  $('#daily-prev').onclick = async () => {
    const r = await api.get('/api/admin/daily-summary');
    openModal({ title: '📊 Ringkasan hari ini', body: `<pre style="white-space:pre-wrap;font-family:var(--font);margin:0;line-height:1.6">${esc(r.text.replace(/\*/g, ''))}</pre>`,
      foot: `<a class="btn btn-primary" target="_blank" href="https://wa.me/?text=${encodeURIComponent(r.text)}">💬 Bagikan ke WhatsApp</a>` });
  };
  // ---- QRIS
  $('#qris-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = await api.post('/api/admin/upload', { data: await resizeImage(f, 900) }); $('#qris-val').value = r.url; $('#qris-prev').innerHTML = `<img src="${esc(r.url)}">`; toast('QRIS terunggah — klik Simpan', 'ok'); } catch (x) { toast(x.message, 'bad'); }
  };
  if ($('#qris-rm')) $('#qris-rm').onclick = () => { $('#qris-val').value = ''; $('#qris-prev').innerHTML = '<span class="muted small">Dihapus — klik Simpan</span>'; };
  // ---- printer
  let prs = []; try { prs = JSON.parse(s.printers || '[]'); } catch { prs = []; }
  const drawPr = () => {
    $('#printers-val').value = JSON.stringify(prs);
    $('#printers').innerHTML = prs.length ? prs.map((p, i) => `<div class="vgroup" data-pi="${i}"><div class="grid-3" style="grid-template-columns:1.2fr 1.3fr .7fr">
        <div class="field"><label>Nama</label><input class="input" data-p="name" value="${esc(p.name || '')}" placeholder="Printer Dapur"></div>
        <div class="field"><label>Alamat IP</label><input class="input" data-p="host" value="${esc(p.host || '')}" placeholder="192.168.1.50"></div>
        <div class="field"><label>Port</label><input class="input" data-p="port" value="${esc(p.port || 9100)}" inputmode="numeric"></div></div>
      <div class="row wrap" style="margin-top:8px;gap:14px">
        <select class="input" data-p="role" style="width:auto;height:36px"><option value="kitchen" ${p.role === 'kitchen' ? 'selected' : ''}>🍳 Tiket dapur</option><option value="receipt" ${p.role === 'receipt' ? 'selected' : ''}>🧾 Struk kasir</option></select>
        <select class="input" data-p="width" style="width:auto;height:36px"><option value="58" ${String(p.width) !== '80' ? 'selected' : ''}>58mm</option><option value="80" ${String(p.width) === '80' ? 'selected' : ''}>80mm</option></select>
        ${p.role === 'kitchen' ? `<label class="row small"><input type="checkbox" data-st="kitchen" ${!p.stations || p.stations.includes('kitchen') ? 'checked' : ''}> Dapur</label><label class="row small"><input type="checkbox" data-st="bar" ${!p.stations || p.stations.includes('bar') ? 'checked' : ''}> Bar</label>` : ''}
        <div class="grow"></div><button class="btn btn-sm" data-test>Tes cetak</button><button class="btn btn-sm btn-ghost" data-rm>🗑</button></div></div>`).join('')
      : '<div class="muted small">Belum ada printer. Tanpa printer jaringan, struk tetap bisa dicetak lewat dialog print browser (USB/Bluetooth printer di perangkat kasir).</div>';
    $$('[data-pi]').forEach((row) => {
      const p = prs[+row.dataset.pi];
      $$('[data-p]', row).forEach((i) => (i.oninput = i.onchange = () => { p[i.dataset.p] = i.dataset.p === 'port' ? +i.value || 9100 : i.value; $('#printers-val').value = JSON.stringify(prs); if (i.dataset.p === 'role') drawPr(); }));
      $$('[data-st]', row).forEach((c) => (c.onchange = () => { p.stations = $$('[data-st]', row).filter((x) => x.checked).map((x) => x.dataset.st); $('#printers-val').value = JSON.stringify(prs); }));
      $('[data-rm]', row).onclick = () => { prs.splice(+row.dataset.pi, 1); drawPr(); };
      $('[data-test]', row).onclick = async (e) => { e.target.disabled = true; try { await api.post('/api/admin/printers/test', p); toast('Tes cetak terkirim ✓', 'ok'); } catch (x) { toast(x.message, 'bad'); } e.target.disabled = false; };
    });
  };
  $('#pr-add').onclick = () => { prs.push({ name: prs.some((p) => p.role === 'receipt') ? 'Printer Dapur' : 'Printer Kasir', host: '', port: 9100, role: prs.some((p) => p.role === 'receipt') ? 'kitchen' : 'receipt', width: 58, stations: ['kitchen', 'bar'] }); drawPr(); };
  drawPr();
  $('#save').onclick = async () => {
    const body = {};
    $$('[data-k]', el).forEach((i) => { body[i.dataset.k] = i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value; });
    try { await api.put('/api/admin/settings', body); await loadSettings(); shell(); route(); toast('Pengaturan disimpan ✓', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
  };
}

// ================================================================ PROMO OTOMATIS
const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
async function promos(el) {
  const [list, prods, cats] = await Promise.all([api.get('/api/admin/promos'), api.get('/api/admin/products'), api.get('/api/admin/categories')]);
  const scope = (p) => (p.product_ids.length ? p.product_ids.map((id) => prods.find((x) => x.id === id)?.name).filter(Boolean).join(', ') : p.category_ids.length ? 'Kategori: ' + p.category_ids.map((id) => cats.find((c) => c.id === id)?.name).filter(Boolean).join(', ') : 'Semua menu');
  el.innerHTML = head('Promo Otomatis', '<button class="btn btn-primary" id="add">＋ Promo</button>') + `
    <p class="muted" style="margin-top:-8px">Promo terpasang otomatis di kasir, menu online & layar pelanggan sesuai jadwal — kasir tidak perlu input apa-apa. Bila beberapa promo berlaku, pelanggan otomatis dapat yang paling untung.</p>
    <div class="row wrap" style="gap:8px;margin-bottom:14px"><span class="muted small">Template cepat:</span>
      <button class="chip" data-tpl="hh">☕ Happy hour 14–17</button><button class="chip" data-tpl="b1g1">🎁 Beli 1 gratis 1</button><button class="chip" data-tpl="min">💸 Min. belanja 100rb potong 15rb</button><button class="chip" data-tpl="wk">📅 Weekend 10%</button></div>
    <div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Promo</th><th>Aturan</th><th>Berlaku untuk</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td class="small">${esc(Pricing.describe(p))}${p.start_date || p.end_date ? `<div class="muted">${esc(p.start_date || '…')} s/d ${esc(p.end_date || '…')}</div>` : ''}</td><td class="small">${esc(scope(p))}</td>
      <td>${!p.active ? '<span class="badge">Nonaktif</span>' : Pricing.isActive(p) ? '<span class="badge badge-ok">● Berlaku sekarang</span>' : '<span class="badge badge-info">Terjadwal</span>'}</td>
      <td style="text-align:right;white-space:nowrap"><label class="switch" style="vertical-align:middle"><input type="checkbox" data-tg="${p.id}" ${p.active ? 'checked' : ''}><span></span></label> <button class="btn btn-sm" data-ed="${p.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-del="${p.id}">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada promo. Coba template di atas 👆</td></tr>'}</tbody></table></div>`;
  const TPL = {
    hh: { name: 'Happy Hour', type: 'percent', value: 20, start_time: '14:00', end_time: '17:00', days: [1, 2, 3, 4, 5] },
    b1g1: { name: 'Beli 1 Gratis 1', type: 'bxgy', buy_qty: 1, free_qty: 1 },
    min: { name: 'Belanja 100rb hemat 15rb', type: 'amount', value: 15000, min_spend: 100000 },
    wk: { name: 'Weekend Ceria', type: 'percent', value: 10, days: [0, 6] },
  };
  const edit = (p) => {
    const d = p ? JSON.parse(JSON.stringify(p)) : { name: '', type: 'percent', value: 10, min_spend: 0, max_discount: 0, buy_qty: 1, free_qty: 1, days: [], start_time: '', end_time: '', start_date: '', end_date: '', product_ids: [], category_ids: [], active: 1 };
    const m = openModal({
      title: p?.id ? 'Edit Promo' : 'Promo Baru', size: 'wide',
      body: `<div class="col" style="gap:12px">
        <div class="field"><label>Nama promo (tampil ke pelanggan)</label><input class="input" id="pm-name" value="${esc(d.name)}" autofocus></div>
        <div class="seg full" id="pm-type"><button data-t="percent">Diskon %</button><button data-t="amount">Potongan Rp</button><button data-t="bxgy">Beli X Gratis Y</button></div>
        <div id="pm-val"></div>
        <div class="grid-2"><div class="field"><label>Min. belanja (Rp)</label><input class="input" id="pm-min" inputmode="numeric" value="${d.min_spend || 0}"></div>
          <div class="field"><label>Berlaku untuk</label><select class="input" id="pm-scope"><option value="all">Semua menu</option><option value="cat" ${d.category_ids.length ? 'selected' : ''}>Kategori tertentu</option><option value="prod" ${d.product_ids.length ? 'selected' : ''}>Produk tertentu</option></select></div></div>
        <div id="pm-pick"></div>
        <div class="field"><label>Hari berlaku <span class="muted">(kosong = setiap hari)</span></label><div class="row wrap" id="pm-days">${DAY_NAMES.map((n, i) => `<button class="chip ${d.days.includes(i) ? 'active' : ''}" data-d="${i}" style="height:32px">${n}</button>`).join('')}</div></div>
        <div class="grid-2"><div class="field"><label>Jam mulai</label><input type="time" class="input" id="pm-st" value="${esc(d.start_time)}"></div><div class="field"><label>Jam selesai</label><input type="time" class="input" id="pm-et" value="${esc(d.end_time)}"></div></div>
        <div class="grid-2"><div class="field"><label>Tanggal mulai</label><input type="date" class="input" id="pm-sd" value="${esc(d.start_date)}"></div><div class="field"><label>Tanggal selesai</label><input type="date" class="input" id="pm-ed" value="${esc(d.end_date)}"></div></div>
        <div class="card card-pad small" id="pm-prev" style="background:var(--brand-50);border:0"></div></div>`,
      foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="pm-ok">Simpan Promo</button>',
      onMount: (mel) => {
        const read = () => {
          d.name = $('#pm-name', mel).value; d.min_spend = num($('#pm-min', mel).value);
          d.start_time = $('#pm-st', mel).value; d.end_time = $('#pm-et', mel).value; d.start_date = $('#pm-sd', mel).value; d.end_date = $('#pm-ed', mel).value;
          if ($('#pm-v', mel)) d.value = num($('#pm-v', mel).value);
          if ($('#pm-max', mel)) d.max_discount = num($('#pm-max', mel).value);
          if ($('#pm-buy', mel)) { d.buy_qty = Math.max(1, num($('#pm-buy', mel).value)); d.free_qty = Math.max(1, num($('#pm-free', mel).value)); }
        };
        const prev = () => { read(); $('#pm-prev', mel).innerHTML = `<b>Pratinjau:</b> ${esc(Pricing.describe({ ...d, active: 1 }))} · ${Pricing.isActive({ ...d, active: 1 }) ? '✅ akan berlaku sekarang' : '⏰ belum berlaku saat ini'}`; };
        const drawVal = () => {
          $$('#pm-type button', mel).forEach((b) => b.classList.toggle('active', b.dataset.t === d.type));
          $('#pm-val', mel).innerHTML = d.type === 'bxgy'
            ? `<div class="grid-2"><div class="field"><label>Beli (qty)</label><input class="input" id="pm-buy" inputmode="numeric" value="${d.buy_qty}"></div><div class="field"><label>Gratis (qty)</label><input class="input" id="pm-free" inputmode="numeric" value="${d.free_qty}"></div></div><div class="muted small">Item termurah di tiap kelompok yang digratiskan.</div>`
            : `<div class="grid-2"><div class="field"><label>${d.type === 'percent' ? 'Diskon (%)' : 'Potongan (Rp)'}</label><input class="input" id="pm-v" inputmode="numeric" value="${d.value}"></div>
               ${d.type === 'percent' ? `<div class="field"><label>Maks. potongan (Rp, 0 = tanpa batas)</label><input class="input" id="pm-max" inputmode="numeric" value="${d.max_discount || 0}"></div>` : ''}</div>`;
          $$('input', $('#pm-val', mel)).forEach((i) => (i.oninput = prev)); prev();
        };
        const drawPick = () => {
          const sc = $('#pm-scope', mel).value;
          if (sc === 'all') { d.product_ids = []; d.category_ids = []; $('#pm-pick', mel).innerHTML = ''; return; }
          const isCat = sc === 'cat'; const items = isCat ? cats : prods; const sel = isCat ? d.category_ids : d.product_ids;
          if (isCat) d.product_ids = []; else d.category_ids = [];
          $('#pm-pick', mel).innerHTML = `<div class="row wrap" style="gap:6px;max-height:160px;overflow:auto">${items.map((x) => `<button class="chip ${sel.includes(x.id) ? 'active' : ''}" data-x="${x.id}" style="height:30px;font-size:12px">${esc((x.icon || x.emoji || '') + ' ' + x.name)}</button>`).join('')}</div>`;
          $$('[data-x]', mel).forEach((b) => (b.onclick = () => { const id = +b.dataset.x; const i = sel.indexOf(id); i >= 0 ? sel.splice(i, 1) : sel.push(id); b.classList.toggle('active'); }));
        };
        $$('#pm-type button', mel).forEach((b) => (b.onclick = () => { read(); d.type = b.dataset.t; drawVal(); }));
        $('#pm-scope', mel).onchange = drawPick;
        $$('#pm-days [data-d]', mel).forEach((b) => (b.onclick = () => { const i = +b.dataset.d; const k = d.days.indexOf(i); k >= 0 ? d.days.splice(k, 1) : d.days.push(i); b.classList.toggle('active'); prev(); }));
        $$('#pm-name, #pm-min, #pm-st, #pm-et, #pm-sd, #pm-ed', mel).forEach((i) => (i.oninput = prev));
        $('#pm-ok', mel).onclick = async () => { read(); try { p?.id ? await api.put('/api/admin/promos/' + p.id, d) : await api.post('/api/admin/promos', d); toast('Promo disimpan', 'ok'); m.close(); route(); } catch (e) { toast(e.message, 'bad'); } };
        drawVal(); drawPick();
      },
    });
  };
  $('#add').onclick = () => edit(null);
  $$('[data-tpl]').forEach((b) => (b.onclick = () => edit({ ...TPL[b.dataset.tpl], id: null, min_spend: TPL[b.dataset.tpl].min_spend || 0, max_discount: 0, buy_qty: TPL[b.dataset.tpl].buy_qty || 1, free_qty: TPL[b.dataset.tpl].free_qty || 1, value: TPL[b.dataset.tpl].value || 0, days: TPL[b.dataset.tpl].days || [], start_time: TPL[b.dataset.tpl].start_time || '', end_time: TPL[b.dataset.tpl].end_time || '', start_date: '', end_date: '', product_ids: [], category_ids: [], active: 1 })));
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(list.find((x) => x.id === +b.dataset.ed))));
  $$('[data-tg]').forEach((c) => (c.onchange = async () => { await api.put('/api/admin/promos/' + c.dataset.tg, { active: c.checked }); route(); }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmDialog('Hapus promo ini?', { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/promos/' + b.dataset.del); route(); } }));
}

// ================================================================ BAHAN & STOK
async function inventory(el) {
  const st = inventory.st || (inventory.st = { tab: 'list' });
  const ings = await api.get('/api/admin/ingredients');
  const low = ings.filter((i) => i.low);
  const value = ings.reduce((a, i) => a + i.value, 0);
  const fq = (n) => (Math.round(n * 100) / 100).toLocaleString('id-ID');
  el.innerHTML = head('Bahan Baku & Stok', '<button class="btn btn-primary" id="add">＋ Bahan</button>') + `
    <div class="kpis"><div class="card kpi"><div class="l">Jumlah bahan</div><div class="v">${ings.length}</div></div>
      <div class="card kpi"><div class="l">Nilai persediaan</div><div class="v">${rp(value)}</div></div>
      <div class="card kpi"><div class="l">Stok menipis</div><div class="v ${low.length ? 'down' : ''}">${low.length}</div><div class="d muted">${low.map((i) => esc(i.name)).slice(0, 3).join(', ')}</div></div></div>
    <div class="seg" id="tabs" style="margin-bottom:12px">${[['list', '📦 Bahan'], ['in', '📥 Stok Masuk'], ['opname', '📋 Stock Opname'], ['moves', '🔁 Riwayat Mutasi']].map(([k, v]) => `<button data-t="${k}" class="${st.tab === k ? 'active' : ''}">${v}</button>`).join('')}</div>
    <div id="inv"></div>`;
  $$('#tabs button').forEach((b) => (b.onclick = () => { st.tab = b.dataset.t; route(); }));
  const editIng = (i) => openModal({
    title: i ? 'Edit Bahan' : 'Bahan Baru',
    body: `<div class="col"><div class="grid-2"><div class="field"><label>Nama bahan</label><input class="input" id="i-n" value="${esc(i?.name || '')}" placeholder="mis. Susu UHT" autofocus></div>
      <div class="field"><label>Satuan</label><input class="input" id="i-u" value="${esc(i?.unit || 'gr')}" list="units"><datalist id="units">${['gr', 'kg', 'ml', 'liter', 'pcs', 'butir', 'pack', 'botol'].map((u) => `<option value="${u}">`).join('')}</datalist></div></div>
      <div class="grid-3">${i ? '' : '<div class="field"><label>Stok awal</label><input class="input" id="i-s" inputmode="decimal" value="0"></div>'}
      <div class="field"><label>Stok minimum</label><input class="input" id="i-m" inputmode="decimal" value="${i?.min_stock || 0}"></div>
      <div class="field"><label>Harga per satuan (Rp)</label><input class="input" id="i-c" inputmode="decimal" value="${i?.cost_per_unit || 0}"></div></div>
      <div class="muted small">💡 Contoh: susu 1 liter Rp18.000 → satuan <b>ml</b>, harga <b>18</b>. Stok berikutnya diubah lewat Stok Masuk / Opname agar tercatat.</div></div>`,
    foot: `${i ? '<button class="btn btn-ghost" id="i-del" style="color:var(--bad)">Hapus</button><div class="grow"></div>' : ''}<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="i-ok">Simpan</button>`,
    onMount: (m, h) => {
      const v = (id) => Number(String($(id, m)?.value || '0').replace(',', '.')) || 0;
      $('#i-ok', m).onclick = async () => { const b = { name: $('#i-n', m).value, unit: $('#i-u', m).value, min_stock: v('#i-m'), cost_per_unit: v('#i-c') }; if (!i) b.stock = v('#i-s'); try { i ? await api.put('/api/admin/ingredients/' + i.id, b) : await api.post('/api/admin/ingredients', b); h.close(); route(); } catch (e) { toast(e.message, 'bad'); } };
      if ($('#i-del', m)) $('#i-del', m).onclick = async () => { if (await confirmDialog(`Hapus ${esc(i.name)}? Resep yang memakai bahan ini ikut dihapus.`, { danger: true, ok: 'Hapus' })) { await api.del('/api/admin/ingredients/' + i.id); h.close(); route(); } };
    },
  });
  $('#add').onclick = () => editIng(null);
  const box = $('#inv');
  if (st.tab === 'list') {
    box.innerHTML = `<div class="card tbl-wrap">${ings.length ? `<table class="tbl"><thead><tr><th>Bahan</th><th class="num">Stok</th><th class="num">Minimum</th><th class="num">Harga/satuan</th><th class="num">Nilai</th><th class="num">Dipakai di</th><th></th></tr></thead><tbody>
      ${ings.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td class="num"><span class="badge ${i.stock <= 0 ? 'badge-bad' : i.low ? 'badge-warn' : 'badge-ok'}">${fq(i.stock)} ${esc(i.unit)}</span></td><td class="num muted">${fq(i.min_stock)}</td>
        <td class="num">${rp(i.cost_per_unit)}</td><td class="num">${rp(i.value)}</td><td class="num">${i.used_by} menu</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-w="${i.id}">🗑 Waste</button> <button class="btn btn-sm" data-e="${i.id}">Edit</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty"><div class="ico">📦</div>Belum ada bahan baku.<br><span class="small">Tambahkan bahan, lalu atur resep di tiap produk (Produk › Edit › Resep).</span></div>'}</div>`;
    $$('[data-e]', box).forEach((b) => (b.onclick = () => editIng(ings.find((x) => x.id === +b.dataset.e))));
    $$('[data-w]', box).forEach((b) => (b.onclick = () => {
      const i = ings.find((x) => x.id === +b.dataset.w);
      openModal({ title: `Waste: ${esc(i.name)}`, body: `<div class="col"><div class="field"><label>Jumlah terbuang (${esc(i.unit)})</label><input class="input" id="w-q" inputmode="decimal" autofocus></div><div class="field"><label>Alasan</label><input class="input" id="w-n" placeholder="mis. basi, tumpah"></div></div>`,
        foot: '<button class="btn" data-close>Batal</button><button class="btn btn-bad" id="w-ok">Catat waste</button>',
        onMount: (m, h) => { $('#w-ok', m).onclick = async () => { try { await api.post('/api/admin/stock/waste', { ingredient_id: i.id, qty: Number($('#w-q', m).value.replace(',', '.')), note: $('#w-n', m).value }); h.close(); toast('Waste dicatat', 'ok'); route(); } catch (e) { toast(e.message, 'bad'); } }; } });
    }));
  } else if (st.tab === 'in') {
    const rows = [{ ingredient_id: ings[0]?.id, qty: '', unit_cost: ings[0]?.cost_per_unit || 0 }];
    const draw = () => {
      box.innerHTML = `<div class="card form-sec"><h3>📥 Catat stok masuk / pembelian</h3><p>Harga rata-rata bahan diperbarui otomatis (weighted average), HPP menu ikut menyesuaikan.</p>
        <div class="field" style="max-width:360px;margin-bottom:12px"><label>Supplier</label><input class="input" id="sup" placeholder="mis. Toko Sumber Rejeki"></div>
        ${rows.map((r, i) => `<div class="vchoice" data-ri="${i}" style="grid-template-columns:1.6fr 1fr 1fr 36px;margin-bottom:6px">
          <select class="input" data-k="ingredient_id">${ings.map((x) => `<option value="${x.id}" ${x.id === r.ingredient_id ? 'selected' : ''}>${esc(x.name)} (${esc(x.unit)})</option>`).join('')}</select>
          <input class="input" data-k="qty" inputmode="decimal" placeholder="Jumlah" value="${r.qty}"><input class="input" data-k="unit_cost" inputmode="decimal" placeholder="Harga/satuan" value="${r.unit_cost}">
          <button class="btn btn-sm btn-ghost btn-icon" data-rm>✕</button></div>`).join('')}
        <div class="row" style="margin-top:10px"><button class="btn btn-sm btn-soft" id="row-add">＋ Baris</button><div class="grow"></div><b id="in-total"></b><button class="btn btn-primary" id="in-ok">Simpan stok masuk</button></div></div>`;
      const total = () => { $('#in-total').textContent = 'Total ' + rp(rows.reduce((a, r) => a + (Number(String(r.qty).replace(',', '.')) || 0) * (Number(String(r.unit_cost).replace(',', '.')) || 0), 0)); };
      $$('[data-ri]', box).forEach((row) => {
        const r = rows[+row.dataset.ri];
        $$('[data-k]', row).forEach((i) => (i.oninput = i.onchange = () => { r[i.dataset.k] = i.dataset.k === 'ingredient_id' ? +i.value : i.value; if (i.dataset.k === 'ingredient_id') { r.unit_cost = ings.find((x) => x.id === +i.value)?.cost_per_unit || 0; draw(); } total(); }));
        $('[data-rm]', row).onclick = () => { rows.splice(+row.dataset.ri, 1); if (!rows.length) rows.push({ ingredient_id: ings[0]?.id, qty: '', unit_cost: 0 }); draw(); };
      });
      $('#row-add').onclick = () => { rows.push({ ingredient_id: ings[0]?.id, qty: '', unit_cost: ings[0]?.cost_per_unit || 0 }); draw(); };
      $('#in-ok').onclick = async () => {
        try { const r = await api.post('/api/admin/stock/in', { supplier: $('#sup').value, items: rows.map((x) => ({ ingredient_id: x.ingredient_id, qty: Number(String(x.qty).replace(',', '.')), unit_cost: Number(String(x.unit_cost).replace(',', '.')) })) }); toast(`Stok masuk dicatat · ${rp(r.total)}`, 'ok'); st.tab = 'list'; route(); }
        catch (e) { toast(e.message, 'bad'); }
      };
      total();
    };
    if (!ings.length) box.innerHTML = '<div class="empty">Tambahkan bahan baku dulu</div>'; else draw();
  } else if (st.tab === 'opname') {
    box.innerHTML = `<div class="card form-sec"><h3>📋 Stock opname</h3><p>Hitung stok fisik di gudang/dapur, isi kolom “Aktual”. Selisih tercatat sebagai penyesuaian & masuk log audit. Kosongkan yang tidak dihitung.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Bahan</th><th class="num">Di sistem</th><th style="width:160px">Aktual</th><th class="num">Selisih</th></tr></thead><tbody>
      ${ings.map((i) => `<tr data-id="${i.id}"><td><b>${esc(i.name)}</b></td><td class="num">${fq(i.stock)} ${esc(i.unit)}</td><td><input class="input" inputmode="decimal" style="height:36px" data-act></td><td class="num" data-diff>-</td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:12px"><input class="input" id="op-note" placeholder="Catatan (opsional)" style="max-width:320px"><div class="grow"></div><button class="btn btn-primary" id="op-ok">Simpan opname</button></div></div>`;
    $$('[data-act]', box).forEach((inp) => (inp.oninput = () => {
      const tr = inp.closest('tr'); const i = ings.find((x) => x.id === +tr.dataset.id);
      const v = Number(inp.value.replace(',', '.')); const d = inp.value === '' ? null : Math.round((v - i.stock) * 100) / 100;
      $('[data-diff]', tr).innerHTML = d == null ? '-' : `<b class="${d < 0 ? 'down' : d > 0 ? 'up' : ''}">${d > 0 ? '+' : ''}${fq(d)} · ${rp(d * i.cost_per_unit)}</b>`;
    }));
    $('#op-ok').onclick = async () => {
      const counts = $$('tr[data-id]', box).map((tr) => ({ ingredient_id: +tr.dataset.id, actual: $('[data-act]', tr).value === '' ? null : Number($('[data-act]', tr).value.replace(',', '.')) })).filter((x) => x.actual != null);
      if (!counts.length) return toast('Isi minimal satu stok aktual', 'warn');
      try { const r = await api.post('/api/admin/stock/opname', { counts, note: $('#op-note').value }); toast(`${r.adjusted} bahan disesuaikan · selisih ${rp(r.value)}`, 'ok'); st.tab = 'list'; route(); } catch (e) { toast(e.message, 'bad'); }
    };
  } else {
    const mv = await api.get('/api/admin/stock/moves');
    const TYPE = { sale: ['Terjual', 'badge-info'], return: ['Kembali', ''], purchase: ['Masuk', 'badge-ok'], adjust: ['Penyesuaian', 'badge-warn'], waste: ['Waste', 'badge-bad'] };
    box.innerHTML = `<div class="card tbl-wrap">${mv.length ? `<table class="tbl"><thead><tr><th>Waktu</th><th>Bahan</th><th>Jenis</th><th class="num">Jumlah</th><th>Keterangan</th><th>Oleh</th></tr></thead><tbody>
      ${mv.map((m) => `<tr><td class="small">${fmtDateTime(m.created_at)}</td><td><b>${esc(m.name)}</b></td><td><span class="badge ${TYPE[m.type]?.[1] || ''}">${TYPE[m.type]?.[0] || m.type}</span></td>
      <td class="num"><b class="${m.qty < 0 ? 'down' : 'up'}">${m.qty > 0 ? '+' : ''}${fq(m.qty)} ${esc(m.unit)}</b></td><td class="small muted">${esc(m.note || m.ref || '')}</td><td class="small">${esc(m.staff_name || '-')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Belum ada mutasi 30 hari terakhir</div>'}</div>`;
  }
}

// ================================================================ LOG AKTIVITAS
async function audit(el) {
  const st = audit.st || (audit.st = { from: dateAdd(todayStr(), -6), to: todayStr(), action: '' });
  const list = await api.get(`/api/admin/audit?from=${st.from}&to=${st.to}&action=${st.action}`);
  const ICON = { void_item: '🗑', cancel: '❌', refund: '↩️', discount: '🏷', points_redeem: '⭐', shift_close: '⏱', cash_in: '💵', cash_out: '💸', settings: '⚙️', price_change: '💲', stock_in: '📥', stock_opname: '📋', stock_waste: '🚮', promo: '🎁', backup: '💾', restore: '♻️', import: '📄' };
  const risky = ['void_item', 'cancel', 'refund', 'cash_out', 'discount'];
  const cnt = (a) => list.filter((x) => x.action === a).length;
  el.innerHTML = head('Log Aktivitas', '<button class="btn" id="csv">⬇ Export CSV</button>') + `
    <p class="muted" style="margin-top:-8px">Semua aksi sensitif tercatat permanen: siapa yang melakukan, siapa yang menyetujui, kapan, dan nilainya — untuk mencegah & mendeteksi kecurangan.</p>
    <div class="kpis">${[['void_item', 'Void item'], ['cancel', 'Batal pesanan'], ['refund', 'Refund'], ['discount', 'Diskon manual'], ['cash_out', 'Kas keluar']].map(([a, l]) => `<div class="card kpi" style="cursor:pointer" data-f="${a}"><div class="l">${ICON[a]} ${l}</div><div class="v">${cnt(a)}</div><div class="d muted">${rp(list.filter((x) => x.action === a).reduce((s, x) => s + Math.abs(x.amount), 0))}</div></div>`).join('')}</div>
    <div class="row wrap" style="margin-bottom:12px"><input type="date" class="input" id="af" value="${st.from}" style="width:auto"><span class="muted">s/d</span><input type="date" class="input" id="at" value="${st.to}" style="width:auto">
      <select class="input" id="aa" style="width:auto"><option value="">Semua aksi</option>${Object.keys(ICON).map((a) => `<option value="${a}" ${st.action === a ? 'selected' : ''}>${ICON[a]} ${a}</option>`).join('')}</select></div>
    <div class="card tbl-wrap">${list.length ? `<table class="tbl"><thead><tr><th>Waktu</th><th>Aksi</th><th>Oleh</th><th>Disetujui</th><th>Pesanan</th><th>Detail</th><th class="num">Nilai</th></tr></thead><tbody>
      ${list.map((a) => `<tr style="${risky.includes(a.action) ? '' : 'opacity:.85'}"><td class="small">${fmtDateTime(a.created_at)}</td><td><b>${ICON[a.action] || '•'} ${esc(a.label)}</b></td><td>${esc(a.staff_name || '-')}</td>
        <td>${a.approver_name ? `<span class="badge badge-warn">🔐 ${esc(a.approver_name)}</span>` : '<span class="muted">-</span>'}</td><td class="small">${esc(a.order_code || '')}</td><td class="small">${esc(a.detail)}</td>
        <td class="num">${a.amount ? `<b class="${a.amount < 0 ? 'down' : ''}">${rp(a.amount)}</b>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty"><div class="ico">🛡️</div>Tidak ada aktivitas di periode ini</div>'}</div>`;
  $('#af').onchange = (e) => { st.from = e.target.value; route(); };
  $('#at').onchange = (e) => { st.to = e.target.value; route(); };
  $('#aa').onchange = (e) => { st.action = e.target.value; route(); };
  $$('[data-f]').forEach((c) => (c.onclick = () => { st.action = st.action === c.dataset.f ? '' : c.dataset.f; route(); }));
  $('#csv').onclick = () => downloadCSV(`audit-${st.from}_${st.to}.csv`, [['Waktu', 'Aksi', 'Oleh', 'Disetujui', 'Pesanan', 'Detail', 'Nilai'], ...list.map((a) => [a.created_at, a.label, a.staff_name, a.approver_name, a.order_code, a.detail, a.amount])]);
}

// ================================================================ BACKUP & DATA
async function backup(el) {
  const list = await api.get('/api/admin/backups');
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');
  el.innerHTML = head('Backup & Data', '<label class="btn">⬆ Upload backup<input type="file" accept=".db,application/octet-stream" id="bk-up" hidden></label><button class="btn btn-primary" id="bk">💾 Backup sekarang</button>') + `
    <div class="card form-sec"><h3>💾 Backup database</h3><p>Backup otomatis dibuat setiap hari (disimpan ${esc(A.settings.backup_keep || 14)} hari). Simpan juga salinan ke Google Drive / flashdisk secara berkala.</p>
      <div class="tbl-wrap">${list.length ? `<table class="tbl"><thead><tr><th>File</th><th>Waktu</th><th class="num">Ukuran</th><th></th></tr></thead><tbody>
      ${list.map((b) => `<tr><td><b class="small" style="font-family:monospace">${esc(b.name)}</b> ${/-manual\./.test(b.name) ? '<span class="badge badge-brand">manual</span>' : /pre-restore/.test(b.name) ? '<span class="badge badge-warn">sebelum restore</span>' : '<span class="badge">otomatis</span>'}</td><td class="small">${fmtDateTime(b.created_at)}</td><td class="num">${kb(b.size)}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-dl="${esc(b.name)}">⬇ Unduh</button> ${A.staff.role === 'owner' ? `<button class="btn btn-sm btn-ghost" data-rs="${esc(b.name)}" style="color:var(--bad)">♻️ Restore</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Belum ada backup</div>'}</div></div>
    <div class="card form-sec"><h3>📄 Import / Export produk (CSV / Excel)</h3><p>Export untuk diedit di Excel / Google Sheets, lalu import kembali. Produk dengan nama sama akan diperbarui, kategori baru dibuat otomatis.</p>
      <div class="row wrap"><button class="btn" id="ex">⬇ Export produk</button><label class="btn btn-soft">⬆ Import CSV<input type="file" accept=".csv,text/csv" id="im" hidden></label><button class="btn btn-ghost" id="tpl">Unduh template</button></div>
      <div class="muted small" style="margin-top:8px">Kolom: <code>nama, kategori, harga, hpp, sku, station (kitchen/bar/none), deskripsi, emoji, lacak_stok (1/0), stok, tersedia (1/0)</code></div></div>`;
  const dlBlob = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); };
  $('#bk-up').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!(await confirmDialog(`Pulihkan seluruh data dari <b>${esc(f.name)}</b> (${Math.round(f.size / 1024)} KB)?<br><br>Semua data di server ini akan <b>diganti</b> isi file tersebut. Backup data saat ini dibuat otomatis lebih dulu. Cocok untuk memindahkan data dari komputer lama ke server cloud.`, { title: '⬆ Upload & pulihkan backup', ok: 'Ya, pulihkan', danger: true }))) return;
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
    try {
      toast('Mengunggah & memeriksa backup…');
      const r = await api.post('/api/admin/backups/upload', { data });
      openModal({ title: '✅ Backup valid', body: `<p>Data toko <b>${esc(r.store_name || '-')}</b> (${fmtNum(r.orders)} pesanan) siap dipulihkan.</p>
        <p>${r.auto_restart ? 'Server sedang restart otomatis untuk menerapkan data… halaman akan dimuat ulang dalam beberapa detik.' : 'Restart server (<code>npm start</code>) untuk menerapkan data. Setelah itu login dengan PIN dari data lama.'}</p>`,
        foot: '<button class="btn btn-primary" data-close>OK</button>' });
      if (r.auto_restart) setTimeout(() => location.reload(), 9000);
    } catch (x) { toast(x.message, 'bad'); }
  };
  $('#bk').onclick = async () => { try { const r = await api.post('/api/admin/backups'); toast('Backup dibuat: ' + r.name, 'ok'); route(); } catch (e) { toast(e.message, 'bad'); } };
  $$('[data-dl]').forEach((b) => (b.onclick = async () => {
    const r = await fetch(`/api/admin/backups/${encodeURIComponent(b.dataset.dl)}/download`, { headers: { Authorization: 'Bearer ' + Auth.token } });
    if (!r.ok) return toast('Gagal mengunduh', 'bad');
    dlBlob(await r.blob(), b.dataset.dl);
  }));
  $$('[data-rs]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDialog(`Kembalikan seluruh data ke <b>${esc(b.dataset.rs)}</b>? Data setelah waktu backup itu akan hilang (backup data saat ini dibuat otomatis dulu).`, { danger: true, ok: 'Ya, restore' }))) return;
    try { const r = await api.post(`/api/admin/backups/${encodeURIComponent(b.dataset.rs)}/restore`); openModal({ title: '♻️ Restore dijadwalkan', body: `<p>${esc(r.message)}</p>`, foot: '<button class="btn btn-primary" data-close>OK</button>' }); } catch (e) { toast(e.message, 'bad'); }
  }));
  $('#ex').onclick = async () => { const r = await api.get('/api/admin/export/products'); dlBlob(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }), `produk-${todayStr()}.csv`); toast(`${r.count} produk diexport`, 'ok'); };
  $('#tpl').onclick = () => dlBlob(new Blob(['﻿nama,kategori,harga,hpp,sku,station,deskripsi,emoji,lacak_stok,stok,tersedia\nEs Kopi Susu,Kopi,22000,8000,KS01,bar,Kopi susu gula aren,🥤,0,0,1\n'], { type: 'text/csv' }), 'template-produk.csv');
  $('#im').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const r = await api.post('/api/admin/import/products', { csv: await f.text() });
      openModal({ title: '📄 Import selesai', body: `<p><b>${r.created}</b> produk baru, <b>${r.updated}</b> diperbarui.</p>${r.errors.length ? `<div class="muted small">${r.errors.map(esc).join('<br>')}</div>` : ''}`, foot: '<a class="btn btn-primary" href="#/products">Lihat produk</a>' });
    } catch (x) { toast(x.message, 'bad'); }
    e.target.value = '';
  };
}

// ================================================================ ABSENSI STAF
async function attendance(el) {
  const st = attendance.st || (attendance.st = { from: dateAdd(todayStr(), -6), to: todayStr() });
  const r = await api.get(`/api/admin/attendance?from=${st.from}&to=${st.to}`);
  const hm = (m) => `${Math.floor(m / 60)} j ${m % 60} m`;
  el.innerHTML = head('Absensi Staf', '<button class="btn" id="csv">⬇ Export CSV</button>') + `
    <p class="muted" style="margin-top:-8px">Staf absen masuk & pulang dengan PIN di layar login Kasir / Dapur / Pelayan (tombol ⏱ Absen).</p>
    <div class="card card-pad" style="margin-bottom:14px"><b>🟢 Sedang bertugas (${r.on_duty.length})</b>
      <div class="row wrap" style="margin-top:8px;gap:8px">${r.on_duty.map((d) => `<span class="badge badge-ok" style="height:28px;font-size:13px">${esc(d.name)} · sejak ${fmtTime(d.clock_in)}</span>`).join('') || '<span class="muted small">Tidak ada</span>'}</div></div>
    <div class="row wrap" style="margin-bottom:12px"><input type="date" class="input" id="af" value="${st.from}" style="width:auto"><span class="muted">s/d</span><input type="date" class="input" id="at" value="${st.to}" style="width:auto"></div>
    <div class="cards2"><div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Staf</th><th>Masuk</th><th>Pulang</th><th class="num">Durasi</th></tr></thead><tbody>
      ${r.rows.map((a) => `<tr><td><b>${esc(a.name)}</b> <span class="muted small">${esc(a.role)}</span></td><td>${fmtDateTime(a.clock_in)}</td><td>${a.clock_out ? fmtDateTime(a.clock_out) : '<span class="badge badge-ok">bertugas</span>'}</td><td class="num">${hm(a.minutes)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Belum ada absensi</td></tr>'}</tbody></table></div>
      <div class="card card-pad"><h3>Rekap jam kerja</h3>${r.summary.map((p) => `<div class="hbar"><div class="t ellipsis"><b>${esc(p.name)}</b></div><div class="v" style="width:auto">${p.days} hari · ${hm(p.minutes)}</div></div>`).join('') || '<div class="muted small">-</div>'}</div></div>`;
  $('#af').onchange = (e) => { st.from = e.target.value; route(); };
  $('#at').onchange = (e) => { st.to = e.target.value; route(); };
  $('#csv').onclick = () => downloadCSV(`absensi-${st.from}_${st.to}.csv`, [['Staf', 'Peran', 'Masuk', 'Pulang', 'Menit'], ...r.rows.map((a) => [a.name, a.role, a.clock_in, a.clock_out, a.minutes])]);
}

// ================================================================ ULASAN
async function reviews(el) {
  const st = reviews.st || (reviews.st = { from: dateAdd(todayStr(), -29), to: todayStr(), min: 0 });
  const r = await api.get(`/api/admin/reviews?from=${st.from}&to=${st.to}`);
  const max = Math.max(1, ...r.dist);
  const list = r.list.filter((x) => !st.min || x.rating <= st.min);
  el.innerHTML = head('Ulasan Pelanggan') + `
    <div class="cards2"><div class="card card-pad"><div class="row" style="gap:20px"><div class="center"><div style="font-size:48px;font-weight:800">${r.avg || '-'}</div><div style="color:#ffb400;font-size:20px">${'★'.repeat(Math.round(r.avg))}${'☆'.repeat(5 - Math.round(r.avg))}</div><div class="muted small">${r.count} ulasan</div></div>
      <div class="grow">${[5, 4, 3, 2, 1].map((n) => `<div class="hbar" style="margin-bottom:6px;cursor:pointer" data-min="${n <= 2 ? n : 0}"><div class="t" style="width:40px">${n} ★</div><div class="track"><div class="fill" style="width:${(r.dist[n - 1] / max) * 100}%;background:${n >= 4 ? 'var(--ok)' : n === 3 ? 'var(--warn)' : 'var(--bad)'}"></div></div><div class="v" style="width:40px">${r.dist[n - 1]}</div></div>`).join('')}</div></div></div>
      <div class="card card-pad"><h3>Yang paling sering disebut</h3><div class="row wrap" style="gap:6px">${r.tags.map(([t, n]) => `<span class="badge ${['Lama', 'Kurang enak', 'Pesanan salah', 'Mahal'].includes(t) ? 'badge-bad' : 'badge-ok'}" style="height:28px;font-size:13px">${esc(t)} · ${n}</span>`).join('') || '<span class="muted small">-</span>'}</div></div></div>
    <div class="row wrap" style="margin-bottom:12px"><input type="date" class="input" id="rf" value="${st.from}" style="width:auto"><span class="muted">s/d</span><input type="date" class="input" id="rt" value="${st.to}" style="width:auto">
      <div class="seg"><button data-f="0" class="${!st.min ? 'active' : ''}">Semua</button><button data-f="2" class="${st.min === 2 ? 'active' : ''}">⚠️ Buruk (≤2★)</button></div></div>
    <div class="col">${list.map((x) => `<div class="card card-pad"><div class="row between"><b style="color:#ffb400;font-size:18px">${'★'.repeat(x.rating)}<span style="color:var(--line)">${'★'.repeat(5 - x.rating)}</span></b><span class="muted small">${fmtDateTime(x.created_at)} · #${esc(x.code)}${x.table_name ? ' · ' + esc(x.table_name) : ''}</span></div>
      <div style="margin-top:6px"><b>${esc(x.customer_name || 'Pelanggan')}</b>${x.comment ? ': ' + esc(x.comment) : ''}</div>${x.tags.length ? `<div class="row wrap" style="gap:4px;margin-top:6px">${x.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join('')}</div>` : ''}</div>`).join('') || '<div class="empty"><div class="ico">💬</div>Belum ada ulasan</div>'}</div>`;
  $('#rf').onchange = (e) => { st.from = e.target.value; route(); };
  $('#rt').onchange = (e) => { st.to = e.target.value; route(); };
  $$('[data-f]').forEach((b) => (b.onclick = () => { st.min = +b.dataset.f; route(); }));
}

// ================================================================ ANALITIK
async function analytics(el) {
  const st = analytics.st || (analytics.st = { from: dateAdd(todayStr(), -29), to: todayStr() });
  const a = await api.get(`/api/admin/analytics?from=${st.from}&to=${st.to}`);
  const Q = { star: ['⭐ Bintang', 'Laris & untung besar — pertahankan, taruh paling atas', 'badge-ok'], plowhorse: ['🐴 Kuda Kerja', 'Laris tapi margin tipis — naikkan harga sedikit / kurangi HPP', 'badge-info'],
    puzzle: ['🧩 Teka-teki', 'Untung besar tapi jarang dipesan — promosikan / jadikan rekomendasi', 'badge-warn'], dog: ['🐶 Lemah', 'Jarang laku & margin kecil — pertimbangkan hapus / ganti', 'badge-bad'] };
  const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const hours = [...Array(17)].map((_, i) => i + 6);
  const hm = {}; a.heat.forEach((h) => { hm[h.dow + '-' + h.hour] = h; });
  const hmax = Math.max(1, ...a.heat.map((h) => h.total));
  const SRC = { pos: '🧾 Kasir', self: '📱 QR online', kiosk: '🖥 Kiosk' };
  const CH = { dine_in: 'Dine-in', take_away: 'Takeaway', delivery: 'Delivery', gofood: 'GoFood', grabfood: 'GrabFood', shopeefood: 'ShopeeFood' };
  const srcMax = Math.max(1, ...a.sources.map((x) => x.total));
  el.innerHTML = head('Analitik Bisnis') + `
    <div class="row wrap" style="margin-bottom:14px"><input type="date" class="input" id="af" value="${st.from}" style="width:auto"><span class="muted">s/d</span><input type="date" class="input" id="at" value="${st.to}" style="width:auto"></div>
    <div class="kpis">
      <div class="card kpi"><div class="l">⏱ Rata-rata waktu masak</div><div class="v">${a.kitchen.avg} mnt</div><div class="d muted">median ${a.kitchen.p50} · 90% ≤ ${a.kitchen.p90} mnt</div></div>
      <div class="card kpi"><div class="l">🐢 Pesanan > 15 menit</div><div class="v ${a.kitchen.late ? 'down' : ''}">${a.kitchen.late}</div><div class="d muted">dari ${a.kitchen.count} pesanan</div></div>
      <div class="card kpi"><div class="l">👥 Pelanggan teridentifikasi</div><div class="v">${a.customers.unique}</div><div class="d muted">${a.customers.new} baru · ${a.customers.returning} kembali</div></div>
      <div class="card kpi"><div class="l">🔁 Repeat rate</div><div class="v">${a.customers.repeat_rate}%</div><div class="d muted">pelanggan yang order > 1x</div></div>
      <div class="card kpi"><div class="l">⭐ Rating</div><div class="v">${a.rating.avg || '-'}</div><div class="d muted">${a.rating.n} ulasan</div></div>
    </div>
    <div class="card card-pad" style="margin-bottom:12px"><h3>🔥 Peta jam sibuk (penjualan per hari & jam)</h3><div class="tbl-wrap"><table class="heat"><thead><tr><th></th>${hours.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
      ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<tr><th>${DAYS[d]}</th>${hours.map((h) => { const c = hm[d + '-' + h]; const v = c ? c.total / hmax : 0; return `<td title="${DAYS[d]} ${h}:00 · ${c ? rp(c.total) + ' · ' + c.n + ' trx' : 'sepi'}" style="background:${v ? `color-mix(in srgb, var(--brand) ${Math.round(15 + v * 85)}%, var(--card))` : 'var(--line-2)'}"></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="muted small" style="margin-top:6px">Makin gelap = makin ramai. Pakai untuk atur jadwal staf & jam happy hour di jam sepi.</div></div>
    <div class="card card-pad" style="margin-bottom:12px"><h3>🍽 Menu Engineering</h3><p class="muted small" style="margin-top:-8px">Popularitas vs untung per porsi (garis: ${a.menu.pop_line} porsi · margin ${rp(a.menu.margin_line)}/porsi)</p>
      <div class="quad">${Object.entries(Q).map(([k, [t, d, c]]) => { const it = a.menu.items.filter((x) => x.class === k); return `<div class="qd"><div class="row between"><b>${t}</b><span class="badge ${c}">${it.length}</span></div><div class="muted small" style="margin:2px 0 8px">${d}</div>${it.slice(0, 6).map((x) => `<div class="row between small" style="padding:3px 0"><span class="ellipsis">${esc(x.name)}</span><span class="muted">${x.qty}× · ${x.margin_pct}%</span></div>`).join('') || '<div class="muted small">-</div>'}</div>`; }).join('')}</div></div>
    <div class="cards2"><div class="card card-pad"><h3>🐢 Menu paling lama dimasak</h3>${a.kitchen.slowest.map((x) => `<div class="hbar"><div class="t ellipsis">${esc(x.name)}</div><div class="track"><div class="fill" style="width:${Math.min(100, (x.avg / Math.max(1, a.kitchen.slowest[0].avg)) * 100)}%;background:${x.avg > 15 ? 'var(--bad)' : 'var(--brand)'}"></div></div><div class="v">${x.avg} mnt</div></div>`).join('') || '<div class="muted small">Belum ada data</div>'}</div>
      <div class="card card-pad"><h3>📥 Sumber pesanan</h3>${a.sources.map((x) => `<div class="hbar"><div class="t ellipsis">${SRC[x.source] || x.source} · ${CH[x.channel] || x.channel}</div><div class="track"><div class="fill" style="width:${(x.total / srcMax) * 100}%"></div></div><div class="v">${rp(x.total)}</div></div>`).join('') || '<div class="muted small">-</div>'}</div></div>
    <div class="card card-pad"><h3>🏆 Pelanggan terbaik</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>No. HP</th><th class="num">Order</th><th class="num">Total</th></tr></thead><tbody>
      ${a.customers.top.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.p)}</td><td class="num">${c.n}</td><td class="num"><b>${rp(c.total)}</b></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Isi no. HP pelanggan saat transaksi agar bisa dianalisis</td></tr>'}</tbody></table></div></div>`;
  $('#af').onchange = (e) => { st.from = e.target.value; route(); };
  $('#at').onchange = (e) => { st.to = e.target.value; route(); };
}

// ================================================================ TABEL RESPONSIF
// Di HP tiap baris tabel tampil sebagai kartu: label kolom diambil dari judul tabel (data-label).
(function labelTables() {
  const run = () => document.querySelectorAll('.tbl').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) return;
    t.classList.add('tbl-cards');
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (td.dataset.label == null) td.dataset.label = heads[i] || ''; }));
  });
  let p = false;
  new MutationObserver(() => { if (p) return; p = true; requestAnimationFrame(() => { p = false; run(); }); }).observe(document.body, { childList: true, subtree: true });
})();

// ================================================================ STATUS SISTEM
async function system(el) {
  const s = await api.get('/api/admin/system');
  const mb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');
  const up = (t) => (t > 86400 ? Math.floor(t / 86400) + ' hari ' : '') + Math.floor((t % 86400) / 3600) + ' jam ' + Math.floor((t % 3600) / 60) + ' mnt';
  const row = (k, v, ok) => `<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--line-2)"><span class="muted">${k}</span><b style="text-align:right">${ok === false ? '<span class="badge badge-warn">' + v + '</span>' : ok === true ? '<span class="badge badge-ok">' + v + '</span>' : v}</b></div>`;
  el.innerHTML = head('Status Sistem', '<button class="btn" id="rf">↻ Muat ulang</button>') + `
    <div class="cards2">
      <div class="card card-pad"><h3>🖥 Server</h3>
        ${row('Versi Effixia', esc(s.version))}${row('Berjalan di', esc(s.platform))}${row('Aktif sejak', esc(fmtDateTime(s.started_at)) + ' · ' + up(s.uptime))}
        ${row('HTTPS', s.https ? 'Aktif' : 'Tidak (jaringan lokal)', s.https)}${row('Alamat publik', esc(s.base_url))}${row('Node.js', esc(s.node))}${row('Memori', s.memory_mb + ' MB')}</div>
      <div class="card card-pad"><h3>💾 Data</h3>
        ${row('Database', mb(s.db_size) + (s.wal_size ? ' (+' + mb(s.wal_size) + ' log)' : ''))}${row('Foto produk', mb(s.uploads_size))}${row('Backup', s.backups + ' file · ' + mb(s.backups_size))}
        ${row('Backup terakhir', s.last_backup ? esc(s.last_backup.replace(/^effixia-|\.db$/g, '')) : 'Belum ada', !!s.last_backup)}${s.restore_pending ? row('Restore', 'Menunggu restart', false) : ''}
        ${row('Lokasi data', '<code style="font-size:12px">' + esc(s.data_dir) + '</code>')}
        ${row('Isi', `${fmtNum(s.counts.orders)} pesanan · ${fmtNum(s.counts.products)} produk · ${fmtNum(s.counts.customers)} pelanggan`)}</div>
    </div>
    <div class="cards2">
      <div class="card card-pad"><h3>📡 Koneksi</h3>
        ${row('Perangkat terhubung realtime', s.realtime_clients)}${row('Sesi login aktif', s.sessions)}${row('Push notification', s.push ? s.push_devices + ' perangkat' : 'Tidak aktif', s.push)}</div>
      <div class="card card-pad" style="border-color:color-mix(in srgb, var(--bad) 35%, var(--line))"><h3>🗑 Hapus data uji coba</h3>
        <p class="muted small" style="margin-top:-6px">Sebelum toko dibuka, hapus transaksi percobaan atau seluruh menu contoh. Backup otomatis dibuat dulu, jadi bisa dipulihkan.</p>
        <div class="col"><button class="btn" data-reset="transactions">Hapus semua transaksi & riwayat</button>
        <button class="btn" data-reset="all" style="color:var(--bad)">Hapus semua data demo (menu, pelanggan, promo, transaksi)</button></div></div>
    </div>`;
  $('#rf').onclick = () => route();
  $$('[data-reset]').forEach((b) => (b.onclick = async () => {
    const all = b.dataset.reset === 'all';
    const v = await confirmDialog(`${all ? 'Menu, kategori, bahan, promo, voucher, pelanggan <b>dan</b> semua transaksi akan dihapus. Pengaturan toko, meja & akun pemilik tetap.' : 'Semua pesanan, shift, kas, waiting list, reservasi, ulasan & absensi akan dihapus. Menu & pengaturan tetap.'}<br><br>Ketik <b>HAPUS</b> untuk melanjutkan.`, { title: '🗑 Hapus data', ok: 'Hapus permanen', danger: true, input: 'HAPUS' });
    if (v === false) return;
    try { const r = await api.post('/api/admin/reset', { mode: all ? 'all' : 'transactions', confirm: v }); toast('Data dihapus · backup: ' + (r.backup || '-'), 'ok'); route(); } catch (e) { toast(e.message, 'bad'); }
  }));
}

// ================================================================ POSTER QR MEJA
function qrPosters(r) {
  const s = A.settings;
  const qr = (u) => '/api/qr?text=' + encodeURIComponent(u);
  openModal({
    title: '🪧 Poster QR siap cetak', size: 'wide',
    body: `<p class="muted" style="margin-top:0">Pilih model, lalu cetak di kertas A4 (bisa dipotong). Info WiFi diambil dari Pengaturan.</p>
      <div class="seg full" id="pt"><button data-t="tent" class="active">⛺ Tent card (dilipat)</button><button data-t="card">🃏 Kartu A6 (4/lembar)</button><button data-t="sticker">🏷 Stiker kecil (8/lembar)</button></div>
      <div class="field" style="margin-top:12px"><label>Teks ajakan</label><input class="input" id="pt-cta" value="Scan untuk lihat menu & pesan"></div>
      <label class="row" style="margin-top:10px"><input type="checkbox" id="pt-take" checked> Sertakan QR takeaway / umum</label>`,
    foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="pt-go">🖨 Cetak</button>',
    onMount: (el, m) => {
      let t = 'tent';
      $$('#pt button', el).forEach((b) => (b.onclick = () => { t = b.dataset.t; $$('#pt button', el).forEach((x) => x.classList.toggle('active', x === b)); }));
      $('#pt-go', el).onclick = () => {
        const cta = esc($('#pt-cta', el).value);
        const list = [...($('#pt-take', el).checked ? [{ name: 'Takeaway', url: r.takeaway }] : []), ...r.tables];
        const wifi = s.wifi_name ? `<div class="pw">📶 ${esc(s.wifi_name)}${s.wifi_pass ? ' · ' + esc(s.wifi_pass) : ''}</div>` : '';
        const one = (x, big) => `<div class="pc ${t}"><div class="pl">${esc(s.logo_emoji || '')}</div><div class="ps">${esc(s.store_name)}</div>
          <img src="${qr(x.url)}"><div class="pt">${esc(x.name)}</div>${big ? `<div class="pa">${cta}</div>${wifi}` : ''}</div>`;
        const css = `<style>.posters{width:210mm;display:grid;gap:4mm;padding:6mm;box-sizing:border-box;font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:#111}
          .posters.tent{grid-template-columns:1fr}.posters.card{grid-template-columns:1fr 1fr}.posters.sticker{grid-template-columns:1fr 1fr 1fr 1fr}
          .pc{border:1.5px dashed #999;border-radius:5mm;text-align:center;padding:6mm 4mm;break-inside:avoid;box-sizing:border-box}
          .pc.tent{height:135mm;display:grid;grid-template-rows:1fr 1fr}.pc.tent .half{display:flex;flex-direction:column;align-items:center;justify-content:center}
          .pc.tent .half.flip{transform:rotate(180deg);border-bottom:1px dotted #bbb}
          .pl{font-size:22pt}.ps{font-weight:800;font-size:13pt}.pt{font-weight:800;font-size:20pt;margin-top:1mm}.pa{font-size:10pt;margin-top:1mm}.pw{font-size:9pt;margin-top:2mm;color:#444}
          .pc img{width:48mm;height:48mm;margin:2mm auto}.pc.sticker img{width:30mm;height:30mm}.pc.sticker .pt{font-size:12pt}.pc.sticker .ps{font-size:8pt}.pc.sticker .pl{font-size:12pt}</style>`;
        const body = t === 'tent'
          ? list.map((x) => `<div class="pc tent"><div class="half flip">${one(x, true).replace(/^<div class="pc tent">|<\/div>$/g, '')}</div><div class="half">${one(x, true).replace(/^<div class="pc tent">|<\/div>$/g, '')}</div></div>`).join('')
          : list.map((x) => one(x, t === 'card')).join('');
        printHTML(`${css}<div class="posters ${t}">${body}</div>`);
        m.close();
      };
    },
  });
}

// ================================================================ SUPPLIER & PURCHASE ORDER
async function purchasing(el) {
  const [sups, pos, sug, ings] = await Promise.all([api.get('/api/admin/suppliers'), api.get('/api/admin/po'), api.get('/api/admin/po/suggest'), api.get('/api/admin/ingredients')]);
  const ST = { draft: ['Draf', ''], sent: ['Dikirim', 'badge-info'], received: ['Diterima', 'badge-ok'], cancelled: ['Batal', 'badge-bad'] };
  const wa = (phone, text) => { let p = String(phone || '').replace(/\D/g, ''); if (p.startsWith('0')) p = '62' + p.slice(1); return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
  el.innerHTML = head('Supplier & Purchase Order', '<button class="btn" id="sp-add">＋ Supplier</button><button class="btn btn-primary" id="po-add">＋ Buat PO</button>') + `
    ${sug.length ? `<div class="card card-pad" style="margin-bottom:14px;border-color:var(--warn);background:var(--warn-50)"><div class="row between wrap"><div><b>⚠️ ${sug.length} bahan di bawah stok minimum</b>
      <div class="small muted">${sug.map((x) => `${esc(x.name)} (${Math.round(x.stock * 100) / 100}/${x.min_stock} ${esc(x.unit)})`).join(' · ')}</div></div><button class="btn btn-primary btn-sm" id="po-auto">Buat PO otomatis</button></div></div>` : ''}
    <div class="cards2"><div class="card tbl-wrap"><table class="tbl"><thead><tr><th>No. PO</th><th>Supplier</th><th>Status</th><th class="num">Total</th><th></th></tr></thead><tbody>
      ${pos.map((p) => `<tr><td><b>${esc(p.code)}</b><div class="muted small">${fmtDateTime(p.created_at)} · ${p.items.length} bahan</div></td><td>${esc(p.supplier?.name || '-')}</td>
        <td><span class="badge ${ST[p.status][1]}">${ST[p.status][0]}</span></td><td class="num">${rp(p.total)}</td><td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-po="${p.id}">Buka</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada PO</td></tr>'}</tbody></table></div>
      <div class="card card-pad"><h3>🏪 Supplier</h3>${sups.map((x) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line-2)"><div><b>${esc(x.name)}</b><div class="muted small">${esc(x.phone || '-')}${x.note ? ' · ' + esc(x.note) : ''}</div></div><button class="btn btn-sm btn-ghost" data-sp="${x.id}">Edit</button></div>`).join('') || '<div class="muted small">Belum ada supplier</div>'}</div></div>`;
  const editSup = (x) => openModal({
    title: x ? 'Edit Supplier' : 'Supplier Baru',
    body: `<div class="col"><div class="field"><label>Nama</label><input class="input" id="s-n" value="${esc(x?.name || '')}" autofocus></div><div class="field"><label>No. WhatsApp</label><input class="input" id="s-p" value="${esc(x?.phone || '')}" inputmode="tel"></div><div class="field"><label>Catatan</label><input class="input" id="s-no" value="${esc(x?.note || '')}" placeholder="mis. kirim Senin & Kamis"></div></div>`,
    foot: `${x ? '<button class="btn btn-ghost" id="s-del" style="color:var(--bad)">Hapus</button><div class="grow"></div>' : ''}<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="s-ok">Simpan</button>`,
    onMount: (m, h) => {
      $('#s-ok', m).onclick = async () => { const b = { name: $('#s-n', m).value, phone: $('#s-p', m).value, note: $('#s-no', m).value }; try { x ? await api.put('/api/admin/suppliers/' + x.id, b) : await api.post('/api/admin/suppliers', b); h.close(); route(); } catch (e) { toast(e.message, 'bad'); } };
      if ($('#s-del', m)) $('#s-del', m).onclick = async () => { await api.del('/api/admin/suppliers/' + x.id); h.close(); route(); };
    },
  });
  const newPO = (pre) => {
    if (!ings.length) return toast('Tambahkan bahan baku dulu di Bahan & Stok', 'warn');
    const rows = pre?.length ? pre.map((x) => ({ ...x })) : [{ ingredient_id: ings[0].id, qty: '', unit_cost: ings[0].cost_per_unit }];
    const m = openModal({
      title: '🧾 Purchase Order baru', size: 'wide',
      body: `<div class="field" style="margin-bottom:12px"><label>Supplier</label><select class="input" id="po-s"><option value="">— pilih —</option>${sups.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div><div id="po-rows"></div>
        <button class="btn btn-sm btn-soft" id="po-row">＋ Bahan</button><div class="field" style="margin-top:12px"><label>Catatan</label><input class="input" id="po-n" placeholder="mis. kirim sebelum jam 9 pagi"></div>`,
      foot: '<b id="po-t" class="grow"></b><button class="btn" data-close>Batal</button><button class="btn btn-primary" id="po-ok">Simpan PO</button>',
      onMount: (mel) => {
        const draw = () => {
          $('#po-rows', mel).innerHTML = rows.map((r, i) => `<div class="vchoice" data-i="${i}" style="grid-template-columns:1.6fr 1fr 1fr 36px;margin-bottom:6px"><select class="input" data-k="ingredient_id">${ings.map((x) => `<option value="${x.id}" ${x.id === r.ingredient_id ? 'selected' : ''}>${esc(x.name)} (${esc(x.unit)})</option>`).join('')}</select>
            <input class="input" data-k="qty" inputmode="decimal" placeholder="Jumlah" value="${r.qty}"><input class="input" data-k="unit_cost" inputmode="decimal" placeholder="Harga/satuan" value="${r.unit_cost}"><button class="btn btn-sm btn-ghost btn-icon" data-rm>✕</button></div>`).join('');
          $('#po-t', mel).textContent = 'Total ' + rp(rows.reduce((a, r) => a + (+r.qty || 0) * (+r.unit_cost || 0), 0));
          $$('[data-i]', mel).forEach((row) => { const r = rows[+row.dataset.i]; $$('[data-k]', row).forEach((i) => (i.oninput = i.onchange = () => { r[i.dataset.k] = i.dataset.k === 'ingredient_id' ? +i.value : i.value.replace(',', '.'); $('#po-t', mel).textContent = 'Total ' + rp(rows.reduce((a, x) => a + (+x.qty || 0) * (+x.unit_cost || 0), 0)); })); $('[data-rm]', row).onclick = () => { rows.splice(+row.dataset.i, 1); draw(); }; });
        };
        $('#po-row', mel).onclick = () => { rows.push({ ingredient_id: ings[0].id, qty: '', unit_cost: ings[0].cost_per_unit }); draw(); };
        $('#po-ok', mel).onclick = async () => { try { const p = await api.post('/api/admin/po', { supplier_id: $('#po-s', mel).value, note: $('#po-n', mel).value, items: rows }); m.close(); toast('PO ' + p.code + ' dibuat', 'ok'); route(); openPO(p); } catch (e) { toast(e.message, 'bad'); } };
        draw();
      },
    });
  };
  const openPO = (p) => openModal({
    title: `🧾 ${esc(p.code)} <span class="badge ${ST[p.status][1]}">${ST[p.status][0]}</span>`, size: 'wide',
    body: `<div class="muted small" style="margin-bottom:8px">${esc(p.supplier?.name || 'Tanpa supplier')} · ${fmtDateTime(p.created_at)}${p.received_at ? ' · diterima ' + fmtDateTime(p.received_at) : ''}</div>
      <div class="card tbl-wrap"><table class="tbl"><thead><tr><th>Bahan</th><th class="num">Jumlah</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead><tbody>${p.items.map((x, i) => `<tr><td>${esc(x.name)}</td>
        <td class="num">${p.status === 'received' || p.status === 'cancelled' ? x.qty + ' ' + esc(x.unit) : `<input class="input" data-q="${i}" value="${x.qty}" style="height:32px;width:90px;text-align:right"> ${esc(x.unit)}`}</td><td class="num">${rp(x.unit_cost)}</td><td class="num">${rp(x.qty * x.unit_cost)}</td></tr>`).join('')}</tbody></table></div>
      ${p.note ? `<div class="muted small" style="margin-top:8px">Catatan: ${esc(p.note)}</div>` : ''}
      ${['draft', 'sent'].includes(p.status) ? '<div class="muted small" style="margin-top:8px">Saat barang datang, sesuaikan jumlah aktual lalu tekan <b>Terima barang</b> — stok & harga rata-rata bahan diperbarui otomatis.</div>' : ''}`,
    foot: `${['draft', 'sent'].includes(p.status) ? '<button class="btn btn-ghost" id="po-x" style="color:var(--bad)">Batalkan</button>' : ''}<div class="grow"></div>
      ${p.supplier?.phone ? `<a class="btn" id="po-wa" target="_blank" href="${wa(p.supplier.phone, p.wa_text)}">💬 Kirim via WhatsApp</a>` : `<button class="btn" id="po-copy">📋 Salin teks PO</button>`}
      ${['draft', 'sent'].includes(p.status) ? '<button class="btn btn-ok" id="po-rcv">✓ Terima barang</button>' : ''}`,
    onMount: (m, h) => {
      const act = async (a, body = {}) => { try { const x = await api.post(`/api/admin/po/${p.id}/${a}`, body); h.close(); route(); if (a !== 'cancel') toast(a === 'receive' ? 'Barang diterima — stok bertambah' : 'PO ditandai terkirim', 'ok'); return x; } catch (e) { toast(e.message, 'bad'); } };
      if ($('#po-wa', m)) $('#po-wa', m).addEventListener('click', () => { if (p.status === 'draft') setTimeout(() => act('sent'), 300); });
      if ($('#po-copy', m)) $('#po-copy', m).onclick = () => navigator.clipboard?.writeText(p.wa_text).then(() => toast('Teks PO disalin', 'ok'));
      if ($('#po-x', m)) $('#po-x', m).onclick = () => act('cancel');
      if ($('#po-rcv', m)) $('#po-rcv', m).onclick = () => act('receive', { items: p.items.map((x, i) => ({ ingredient_id: x.ingredient_id, unit_cost: x.unit_cost, qty: +($(`[data-q="${i}"]`, m)?.value || x.qty) })) });
    },
  });
  $('#sp-add').onclick = () => editSup(null);
  $('#po-add').onclick = () => newPO();
  if ($('#po-auto')) $('#po-auto').onclick = () => newPO(sug);
  $$('[data-sp]').forEach((b) => (b.onclick = () => editSup(sups.find((x) => x.id === +b.dataset.sp))));
  $$('[data-po]').forEach((b) => (b.onclick = () => openPO(pos.find((x) => x.id === +b.dataset.po))));
}
