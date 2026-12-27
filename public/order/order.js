/* Effixia — aplikasi pemesanan pelanggan (self-order lewat QR) */
const params = new URLSearchParams(location.search);
const KIOSK = location.pathname.startsWith('/kiosk');
const KIOSK_KEY = KIOSK ? (params.get('k') || (() => { try { return localStorage.getItem('effixia_kiosk_key'); } catch { return ''; } })() || '') : '';
if (KIOSK && params.get('k')) try { localStorage.setItem('effixia_kiosk_key', params.get('k')); } catch { }
if (KIOSK) document.documentElement.classList.add('kiosk');
const TOKEN = params.get('t') || '';
const CART_KEY = 'effixia_cart_' + (TOKEN || 'takeaway');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
};
const S = {
  settings: {}, table: null, categories: [], products: [], open: true,
  cart: store.get(CART_KEY, []), search: '', me: store.get('effixia_me', { name: '', phone: '' }),
  myOrders: store.get('effixia_orders', []).filter((o) => Date.now() - o.at < 12 * 3600e3),
  tracking: params.get('o') || null, trackData: null, lastStatus: {},
};
const app = $('#app');
const uid = () => Math.random().toString(36).slice(2, 9);
const saveCart = () => store.set(CART_KEY, S.cart);
const lineUnit = (l) => { const p = S.products.find((x) => x.id === l.product_id); return p ? p.price + l.options.reduce((a, o) => a + o.price, 0) : 0; };

S.favs = new Set(store.get('effixia_favs', []));
const toggleFav = (id) => { S.favs.has(id) ? S.favs.delete(id) : S.favs.add(id); store.set('effixia_favs', [...S.favs]); haptic(); };

boot();
async function boot() {
  const MENU_KEY = 'effixia_menu_' + (TOKEN || 'takeaway');
  try {
    const r = await api.get('/api/public/menu' + (TOKEN ? '?t=' + encodeURIComponent(TOKEN) : ''));
    store.set(MENU_KEY, r);
    Object.assign(S, { settings: r.settings, table: r.table, categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  } catch (e) {
    const r = store.get(MENU_KEY, null); // offline: tampilkan menu terakhir
    if (!r) { app.innerHTML = `<div class="empty" style="padding-top:30vh"><div class="ico">😵</div>${esc(e.message)}</div>`; return; }
    Object.assign(S, { settings: r.settings, table: r.table, categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  }
  document.title = S.settings.store_name + ' · Menu';
  applyTheme(S.settings.theme_color);
  // manifest ikut membawa token meja supaya app yang di-install langsung membuka meja yang sama
  if (TOKEN) $('link[rel="manifest"]')?.setAttribute('href', '/manifest/order.webmanifest?t=' + encodeURIComponent(TOKEN));
  $('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', S.settings.store_name.slice(0, 14));
  if (!KIOSK) installNudge(S.settings.store_name, 'order');
  if (KIOSK) return kioskBoot();
  startI18n();
  // bersihkan item keranjang yang produknya sudah tidak ada
  S.cart = S.cart.filter((l) => S.products.some((p) => p.id === l.product_id && !p.sold_out));
  if (S.tracking) renderTrack(); else renderMenu();
  let t;
  connectEvents((e) => {
    if (e.type === 'order' && S.tracking) { clearTimeout(t); t = setTimeout(refreshTrack, 300); }
    if (e.type === 'catalog') { clearTimeout(t); t = setTimeout(reloadMenu, 500); }
  });
  setInterval(() => S.tracking && refreshTrack(), 20000);
}
async function reloadMenu() {
  const r = await api.get('/api/public/menu' + (TOKEN ? '?t=' + encodeURIComponent(TOKEN) : '')).catch(() => null);
  if (!r) return;
  Object.assign(S, { categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  if (!S.tracking) renderMenu(true);
}

// ================================================================ MENU
function renderMenu(keepScroll) {
  const y = scrollY;
  const s = S.settings;
  const cats = S.categories.filter((c) => S.products.some((p) => p.category_id === c.id));
  const uncategorized = S.products.filter((p) => !cats.some((c) => c.id === p.category_id));
  const recs = S.products.filter((p) => p.recommended && !p.sold_out);
  const active = S.myOrders.length;
  app.innerHTML = `
    <div class="hero">
      <div class="row" style="gap:12px"><div class="logo">${esc(s.logo_emoji || '🍽️')}</div><div class="grow"><h1>${esc(s.store_name)}</h1><div class="sub">${esc(s.address || 'Pesan langsung dari HP — tanpa antre')}</div></div>
        ${S.settings.lang_en !== '0' ? `<button class="hero-btn" id="lang" aria-label="Bahasa" style="font-size:12px;width:auto;padding:0 10px">${LANG === 'en' ? '🇮🇩 ID' : '🇬🇧 EN'}</button>` : ''}
        ${!KIOSK ? '<button class="hero-btn" id="theme" aria-label="Tema">🌓</button>' : ''}
        ${navigator.share && !KIOSK ? '<button class="hero-btn" id="share" aria-label="Bagikan">⬆︎</button>' : ''}</div>
      ${s.wifi_name && S.table ? `<div class="promo-pill">📶 WiFi <b>${esc(s.wifi_name)}</b>${s.wifi_pass ? ` · sandi <b data-noi18n>${esc(s.wifi_pass)}</b>` : ''}</div>` : ''}
      ${(S.promos || []).filter((p) => Pricing.isActive(p)).slice(0, 1).map((p) => `<div class="promo-pill">🎁 <b>${esc(pn(p))}</b> · ${esc(Pricing.describe(p))}</div>`).join('')}
      <div class="table-chip">${S.table ? `🪑 ${esc(S.table.name)} · Makan di tempat` : KIOSK ? (S.kioskType === 'dine_in' ? '🍽 Makan di sini' : '🛍 Bawa pulang') : '🛍 Bawa pulang / ambil di kasir'}</div>
      ${active && !KIOSK ? `<div class="myorders" id="myorders">🧾 <span class="grow">Lihat status pesanan saya (${active})</span> →</div>` : ''}
    </div>
    ${!S.open ? '<div class="closed">⏸ Pemesanan online sedang ditutup. Silakan pesan langsung di kasir.</div>' : ''}
    <div class="sticky">
      <div class="search"><input class="input" id="q" placeholder="Cari menu favoritmu…" value="${esc(S.search)}"></div>
      <div class="tabs" id="tabs">${S.favs.size && S.products.some((p) => S.favs.has(p.id)) ? '<button data-c="fav">❤️ Favoritku</button>' : ''}${recs.length ? '<button data-c="rec">⭐ Rekomendasi</button>' : ''}${cats.map((c) => `<button data-c="${c.id}">${esc(c.icon || '')} ${esc(cn(c))}</button>`).join('')}</div>
    </div>
    <div id="list"></div>
    ${S.cart.length ? '' : ''}
    <button class="cartbar hidden" id="cartbar"></button>`;
  const drawList = () => {
    const q = S.search.trim().toLowerCase();
    if (q) {
      const res = S.products.filter((p) => p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q));
      $('#list').innerHTML = `<div class="section"><h2>Hasil pencarian</h2>${res.map(itemRow).join('') || '<div class="empty">Menu tidak ditemukan 🙈</div>'}</div>`;
    } else {
      const favs = S.products.filter((p) => S.favs.has(p.id));
      $('#list').innerHTML = (favs.length ? `<div class="section" id="sec-fav"><h2>❤️ Favoritku</h2>${favs.map(itemRow).join('')}</div>` : '') + (recs.length ?`<div class="section" id="sec-rec" style="padding-left:0;padding-right:0"><h2 style="padding:0 16px">⭐ Rekomendasi</h2><div class="recs">${recs.map((p) => `
          <div class="rec" data-id="${p.id}">${thumb(p, 0)}<div class="n">${esc(pn(p))}</div><div class="p">${rp(p.price)}</div></div>`).join('')}</div></div>` : '')
        + cats.map((c) => `<div class="section" id="sec-${c.id}"><h2>${esc(c.icon || '')} ${esc(cn(c))}${c.scheduled ? ` <span class="badge ${c.open_now ? 'badge-ok' : ''}" style="vertical-align:middle">🕘 ${esc(scheduleText(c))}</span>` : ''}</h2>${S.products.filter((p) => p.category_id === c.id).map(itemRow).join('')}</div>`).join('')
        + (uncategorized.length ? `<div class="section"><h2>Lainnya</h2>${uncategorized.map(itemRow).join('')}</div>` : '');
    }
    $$('#list [data-id]').forEach((el) => {
      const p = S.products.find((x) => x.id === +el.dataset.id);
      el.onclick = (e) => {
        if (p.sold_out) return toast('Maaf, menu ini sedang habis', 'warn');
        if (!S.open) return toast('Pemesanan online sedang ditutup', 'warn');
        if (e.target.closest('.add') && !p.options.length) { quickAdd(p); return; }
        openItem(p);
      };
    });
  };
  drawList();
  $('#q').oninput = (e) => { S.search = e.target.value; drawList(); };
  $$('#tabs button').forEach((b) => (b.onclick = () => {
    S.search = ''; $('#q').value = ''; drawList();
    const sec = $('#sec-' + b.dataset.c); if (sec) scrollTo({ top: sec.offsetTop - 110, behavior: 'smooth' });
  }));
  $('#myorders') && ($('#myorders').onclick = () => track(S.myOrders[S.myOrders.length - 1].code));
  $('#lang') && ($('#lang').onclick = () => { setLang(LANG === 'en' ? 'id' : 'en'); renderMenu(true); renderCartBar(); });
  $('#theme') && ($('#theme').onclick = () => { cycleTheme(); });
  $('#share') && ($('#share').onclick = () => navigator.share({ title: s.store_name, text: `Lihat menu ${s.store_name}`, url: location.origin + '/order/' }).catch(() => { }));
  // scroll-spy ringan: maks 1x per frame, hanya menyentuh DOM saat kategori aktif berubah.
  // Sengaja TIDAK memakai scrollIntoView() — di iOS Safari itu memotong momentum scroll (terasa lag & getar).
  let ticking = false; let lastCur;
  const sections = $$('.section[id]'); const tabsEl = $('#tabs');
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      let cur = null;
      for (const sec of sections) { if (sec.getBoundingClientRect().top < 140) cur = sec.id.replace('sec-', ''); else break; }
      if (cur === lastCur) return;
      lastCur = cur;
      let act = null;
      $$('#tabs button').forEach((b) => { const on = b.dataset.c === cur; b.classList.toggle('active', on); if (on) act = b; });
      if (act && tabsEl) tabsEl.scrollTo({ left: Math.max(0, act.offsetLeft - (tabsEl.clientWidth - act.offsetWidth) / 2), behavior: 'smooth' });
    });
  };
  window.onscroll = null;
  window.removeEventListener('scroll', window.__effxSpy || (() => { }));
  window.__effxSpy = onScroll;
  window.addEventListener('scroll', onScroll, { passive: true });
  renderCartBar();
  if (keepScroll) scrollTo(0, y);
}
function itemRow(p) {
  const qty = S.cart.filter((l) => l.product_id === p.id).reduce((a, l) => a + l.qty, 0);
  return `<div class="item ${p.sold_out ? 'sold' : ''}" data-id="${p.id}">
    <div class="grow"><div class="n">${esc(pn(p))}</div><div class="d">${esc(pd(p))}</div>
      <div class="p">${rp(p.price)}</div>${p.sold_out ? `<span class="badge ${p.off_schedule ? '' : 'badge-bad'}" style="margin-top:6px">${p.off_schedule ? 'Belum tersedia jam ini' : 'Habis'}</span>` : ''}</div>
    <div class="pic">${thumb(p, 0)}${p.sold_out ? '' : `<button class="add ${qty ? 'in' : ''}">${qty ? qty + ' di keranjang' : 'Tambah'}</button>`}</div>
  </div>`;
}
function quickAdd(p) {
  const ex = S.cart.find((l) => l.product_id === p.id && !l.options.length && !l.note);
  if (ex) ex.qty++; else S.cart.push({ key: uid(), product_id: p.id, qty: 1, options: [], note: '' });
  saveCart(); toast(`${p.name} ditambahkan`, 'ok');
  if (navigator.vibrate) navigator.vibrate(20);
  renderMenu(true);
}
function renderCartBar() {
  const bar = $('#cartbar'); if (!bar) return;
  const count = S.cart.reduce((a, l) => a + l.qty, 0);
  const sub = S.cart.reduce((a, l) => a + lineUnit(l) * l.qty, 0);
  bar.classList.toggle('hidden', !count);
  bar.innerHTML = `<span><span class="cnt">${count}</span>Lihat keranjang</span><span class="tnum">${rp(sub)}</span>`;
  bar.onclick = openCart;
}

function openItem(p, line) {
  const sel = {};
  p.options.forEach((g) => { sel[g.name] = new Set(line ? line.options.filter((o) => o.group === g.name).map((o) => o.choice) : (g.required && !g.multi ? [g.choices[0]?.name] : [])); });
  let qty = line?.qty || 1;
  const price = () => p.price + p.options.reduce((a, g) => a + g.choices.filter((c) => sel[g.name].has(c.name)).reduce((x, c) => x + (+c.price || 0), 0), 0);
  openModal({
    body: `<div style="margin:-4px -20px 0">${p.image ? `<img src="${esc(p.image)}" style="width:100%;height:220px;object-fit:cover;border-radius:18px 18px 0 0">` : `<div class="thumb" style="width:100%;height:180px;font-size:90px;border-radius:18px 18px 0 0">${esc(p.emoji)}</div>`}</div>
      <div style="padding-top:16px"><div class="row between"><h2>${esc(pn(p))}</h2><button class="fav-btn" id="it-fav" aria-label="Favorit">${S.favs.has(p.id) ? '❤️' : '🤍'}</button></div><div class="muted" style="margin:4px 0 6px">${esc(pd(p))}</div><div style="font-weight:800;font-size:18px">${rp(p.price)}</div></div>
      ${p.options.map((g) => `<div style="margin-top:18px" data-g="${esc(g.name)}">
        <div class="row between" style="margin-bottom:8px"><b>${esc(g.name)}</b><span class="badge ${g.required ? 'badge-bad' : ''}">${g.required ? 'Wajib · pilih 1' : g.multi ? 'Opsional · boleh lebih dari 1' : 'Opsional'}</span></div>
        ${g.choices.map((c) => `<label class="row between" style="padding:10px 0;border-bottom:1px solid var(--line-2);cursor:pointer" data-c="${esc(c.name)}">
          <span>${esc(c.name)}</span><span class="row"><span class="muted">${+c.price ? (c.price > 0 ? '+' : '') + rp(c.price) : 'Gratis'}</span><input type="${g.multi ? 'checkbox' : 'radio'}" name="g-${esc(g.name)}" style="width:20px;height:20px;accent-color:var(--brand)"></span></label>`).join('')}
      </div>`).join('')}
      <div class="field" style="margin-top:18px"><label>Catatan <span class="muted">(opsional)</span></label><input class="input" id="it-note" placeholder="Contoh: tidak pakai es" value="${esc(line?.note || '')}"></div>`,
    foot: `<div class="mini-step" style="height:48px"><button id="it-m" style="width:44px;height:46px">−</button><span id="it-q">${qty}</span><button id="it-p" style="width:44px;height:46px">+</button></div><button class="btn btn-primary btn-lg grow" id="it-add"></button>`,
    onMount: (el, m) => {
      const draw = () => {
        $$('[data-g]', el).forEach((ge) => $$('[data-c]', ge).forEach((lb) => { $('input', lb).checked = sel[ge.dataset.g].has(lb.dataset.c); }));
        $('#it-q', el).textContent = qty;
        $('#it-add', el).textContent = `${line ? 'Perbarui' : 'Tambah'} · ${rp(price() * qty)}`;
      };
      $$('[data-g]', el).forEach((ge) => {
        const g = p.options.find((x) => x.name === ge.dataset.g);
        $$('[data-c]', ge).forEach((lb) => (lb.onclick = (e) => {
          e.preventDefault();
          const s = sel[g.name]; const c = lb.dataset.c;
          if (g.multi) s.has(c) ? s.delete(c) : s.add(c);
          else if (s.has(c) && !g.required) s.clear(); else { s.clear(); s.add(c); }
          draw();
      $('#c-clear', el).onclick = async () => {
        if (!(await confirmDialog('Kosongkan keranjang?', { ok: 'Kosongkan', danger: true }))) return;
        S.cart = []; saveCart(); m.close(); renderMenu(true);
      };
        }));
      });
      $('#it-fav', el).onclick = () => { toggleFav(p.id); $('#it-fav', el).textContent = S.favs.has(p.id) ? '❤️' : '🤍'; };
      $('#it-m', el).onclick = () => { qty = Math.max(1, qty - 1); draw(); };
      $('#it-p', el).onclick = () => { qty = Math.min(50, qty + 1); draw(); };
      $('#it-add', el).onclick = () => {
        const miss = p.options.find((g) => g.required && !sel[g.name].size);
        if (miss) return toast(`Pilih ${miss.name} dulu ya`, 'warn');
        const options = [];
        p.options.forEach((g) => g.choices.forEach((c) => sel[g.name].has(c.name) && options.push({ group: g.name, choice: c.name, price: +c.price || 0 })));
        const note = $('#it-note', el).value.trim();
        if (line) Object.assign(line, { options, note, qty });
        else {
          const key = JSON.stringify(options) + note;
          const ex = S.cart.find((l) => l.product_id === p.id && JSON.stringify(l.options) + l.note === key);
          if (ex) ex.qty += qty; else S.cart.push({ key: uid(), product_id: p.id, qty, options, note });
        }
        saveCart(); m.close();
        if (navigator.vibrate) navigator.vibrate(20);
        if (line) { $$('.modal-backdrop').forEach((x) => x.remove()); openCart(); } else renderMenu(true);
      };
      draw();
      $('#c-clear', el).onclick = async () => {
        if (!(await confirmDialog('Kosongkan keranjang?', { ok: 'Kosongkan', danger: true }))) return;
        S.cart = []; saveCart(); m.close(); renderMenu(true);
      };
    },
  });
}

function totals() {
  const t = Pricing.totals({ promos: S.promos || [], settings: S.settings,
    items: S.cart.map((l) => ({ product_id: l.product_id, category_id: S.products.find((p) => p.id === l.product_id)?.category_id, unit_price: lineUnit(l), qty: l.qty })),
    delivery: S.fulfil === 'delivery' ? { fee: +S.settings.delivery_fee || 0, free_min: +S.settings.delivery_free_min || 0 } : null });
  return { ...t, sub: t.subtotal };
}
function openCart() {
  const s = S.settings;
  const m = openModal({
    title: 'Keranjang Saya', size: 'wide',
    body: `<div class="row between" style="margin-bottom:8px"><span class="muted small">${S.cart.reduce((a, l) => a + l.qty, 0)} item</span><button class="btn btn-ghost btn-sm" id="c-clear" style="color:var(--bad)">Kosongkan</button></div><div id="c-items"></div>
      <div class="col" style="gap:12px;margin-top:16px">
        <div class="field"><label>Nama pemesan *</label><input class="input" id="c-name" placeholder="Nama kamu (dipanggil saat pesanan siap)" value="${esc(S.me.name)}"></div>
        <div class="field"><label>No. WhatsApp <span class="muted">(opsional — kumpulkan poin)</span></label><input class="input" id="c-phone" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(S.me.phone)}"></div>
        <div class="field"><label>Catatan pesanan</label><input class="input" id="c-note" placeholder="Opsional"></div>
        ${!S.table && !KIOSK && (s.delivery_enabled === '1' || s.preorder_enabled === '1') ? `<div class="field"><label>Cara terima pesanan</label>
          <div class="seg full" id="c-ful"><button data-f="pickup" class="${S.fulfil !== 'delivery' ? 'active' : ''}">🛍 Ambil sendiri</button>${s.delivery_enabled === '1' ? `<button data-f="delivery" class="${S.fulfil === 'delivery' ? 'active' : ''}">🛵 Antar ke alamat</button>` : ''}</div></div>
          <div id="c-ful-x"></div>` : ''}
      </div>
      <div class="sum tnum" id="c-sum" style="margin-top:16px;display:flex;flex-direction:column;gap:4px"></div>
      <div class="card card-pad small" style="margin-top:14px;background:var(--line-2);border:0">💳 ${S.table ? 'Pembayaran dilakukan di kasir setelah selesai makan, atau minta bill ke pelayan.' : 'Silakan bayar di kasir dengan menyebutkan nomor antrian Anda.'}${s.self_order_mode === 'confirm' ? ' Pesanan akan dikonfirmasi oleh kasir terlebih dahulu.' : ''}</div>`,
    foot: `<button class="btn btn-primary btn-lg btn-block" id="c-go">Pesan Sekarang</button>`,
    onMount: (el) => {
      const slots = () => {
        // slot jam ambil tiap 15 menit, mulai 20 menit dari sekarang sampai 23:45
        const out = []; const d = new Date(Date.now() + 20 * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
        while (d.getDate() === new Date().getDate() && out.length < 48) { out.push(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`); d.setMinutes(d.getMinutes() + 15); }
        return out;
      };
      const drawFul = () => {
        const box = $('#c-ful-x', el); if (!box) return;
        $$('#c-ful button', el).forEach((b) => b.classList.toggle('active', b.dataset.f === (S.fulfil || 'pickup')));
        box.innerHTML = S.fulfil === 'delivery'
          ? `<div class="field"><label>Alamat lengkap *</label><textarea class="input" id="c-addr" rows="2" placeholder="Jalan, nomor rumah, patokan">${esc(S.me.addr || '')}</textarea>
             <span class="muted small">Ongkir ${+s.delivery_fee ? rp(+s.delivery_fee) : 'gratis'}${+s.delivery_free_min ? ` · gratis untuk belanja ≥ ${rp(+s.delivery_free_min)}` : ''}${s.delivery_area ? ' · area: ' + esc(s.delivery_area) : ''}. No. WhatsApp wajib diisi.</span></div>`
          : s.preorder_enabled === '1' ? `<div class="field"><label>Jam ambil</label><select class="input" id="c-pick"><option value="">Secepatnya (± 15 menit)</option>${slots().map((x) => `<option ${S.pickup === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>` : '';
        if ($('#c-pick', el)) $('#c-pick', el).onchange = (e) => { S.pickup = e.target.value; };
      };
      $$('#c-ful button', el).forEach((b) => (b.onclick = () => { S.fulfil = b.dataset.f; drawFul(); draw(); }));
      drawFul();
      const draw = () => {
        if (!S.cart.length) { m.close(); renderMenu(true); return; }
        $('#c-items', el).innerHTML = S.cart.map((l) => {
          const p = S.products.find((x) => x.id === l.product_id);
          return `<div class="ci" data-k="${l.key}">${thumb(p, 56)}<div class="grow"><b>${esc(pn(p))}</b>
            ${l.options.length ? `<div class="muted small">${esc(optText(l.options))}</div>` : ''}${l.note ? `<div class="small" style="color:var(--warn)">“${esc(l.note)}”</div>` : ''}
            ${p.options.length ? '<a class="small" href="#" data-edit>Ubah</a>' : ''}</div>
            <div class="col" style="align-items:flex-end;gap:6px"><b class="tnum">${rp(lineUnit(l) * l.qty)}</b><div class="mini-step"><button data-d="-1" aria-label="Kurangi jumlah">−</button><span>${l.qty}</span><button data-d="1" aria-label="Tambah jumlah">+</button></div></div></div>`;
        }).join('');
        const t = totals();
        $('#c-sum', el).innerHTML = `<div class="row between muted"><span>Subtotal</span><span>${rp(t.sub)}</span></div>
          ${t.promo_discount ? `<div class="row between" style="color:var(--ok);font-weight:700"><span>🎁 ${esc(t.promo_name)}</span><span>−${rp(t.promo_discount)}</span></div>` : ''}
          ${t.service ? `<div class="row between muted"><span>Service ${s.service_percent}%</span><span>${rp(t.service)}</span></div>` : ''}
          ${t.tax ? `<div class="row between muted"><span>${esc(s.tax_label || 'Pajak')} ${s.tax_percent}%</span><span>${rp(t.tax)}</span></div>` : ''}
          ${S.fulfil === 'delivery' ? `<div class="row between muted"><span>Ongkos kirim</span><span>${t.delivery_fee ? rp(t.delivery_fee) : 'Gratis'}</span></div>` : ''}
          <div class="row between" style="font-weight:800;font-size:18px"><span>Total</span><span>${rp(t.total)}</span></div>`;
        $('#c-go', el).textContent = `Pesan Sekarang · ${rp(t.total)}`;
        $$('.ci', el).forEach((row) => {
          const l = S.cart.find((x) => x.key === row.dataset.k);
          $$('[data-d]', row).forEach((b) => (b.onclick = () => { l.qty += +b.dataset.d; if (l.qty <= 0) S.cart = S.cart.filter((x) => x !== l); saveCart(); draw(); }));
          const ed = $('[data-edit]', row); if (ed) ed.onclick = (e) => { e.preventDefault(); openItem(S.products.find((x) => x.id === l.product_id), l); };
        });
      };
      draw();
      $('#c-clear', el).onclick = async () => {
        if (!(await confirmDialog('Kosongkan keranjang?', { ok: 'Kosongkan', danger: true }))) return;
        S.cart = []; saveCart(); m.close(); renderMenu(true);
      };
      $('#c-go', el).onclick = async () => {
        const name = $('#c-name', el).value.trim();
        if (!name) { $('#c-name', el).focus(); return toast('Isi nama kamu dulu ya', 'warn'); }
        S.me = { name, phone: $('#c-phone', el).value.trim(), addr: $('#c-addr', el)?.value.trim() || S.me.addr || '' }; store.set('effixia_me', S.me);
        const btn = $('#c-go', el); btn.disabled = true; btn.textContent = 'Mengirim pesanan…';
        try {
          const o = await api.post('/api/public/orders', {
            table_token: TOKEN || undefined, customer_name: S.me.name, customer_phone: S.me.phone, note: $('#c-note', el).value,
            kiosk_key: KIOSK ? KIOSK_KEY : undefined, type: KIOSK ? S.kioskType : S.fulfil === 'delivery' && !TOKEN ? 'delivery' : undefined,
            delivery_address: S.fulfil === 'delivery' ? ($('#c-addr', el)?.value || '') : undefined, pickup_at: S.fulfil !== 'delivery' && !TOKEN ? (S.pickup || undefined) : undefined,
            items: S.cart.map((l) => ({ product_id: l.product_id, qty: l.qty, note: l.note, options: l.options.map((x) => ({ group: x.group, choice: x.choice })) })),
          });
          S.cart = []; saveCart();
          if (KIOSK) { m.close(); return kioskDone(o); }
          S.myOrders.push({ code: o.code, at: Date.now() }); store.set('effixia_orders', S.myOrders);
          m.close(); track(o.code, o);
        } catch (e) { toast(e.message, 'bad'); btn.disabled = false; btn.textContent = 'Coba lagi'; }
      };
    },
  });
}

// ================================================================ TRACKING
function track(code, data) {
  S.tracking = code; S.trackData = data || null;
  const u = new URL(location.href); u.searchParams.set('o', code); history.pushState({}, '', u);
  window.onscroll = null; if (window.__effxSpy) window.removeEventListener('scroll', window.__effxSpy); scrollTo(0, 0);
  renderTrack();
}
window.onpopstate = () => {
  const o = new URLSearchParams(location.search).get('o');
  S.tracking = o; if (o) renderTrack(); else renderMenu();
};
async function refreshTrack() {
  if (!S.tracking) return;
  try { S.trackData = await api.get('/api/public/orders/' + S.tracking); } catch { return; }
  const o = S.trackData; const prev = S.lastStatus[o.code];
  if (prev && prev !== o.kitchen_status && o.kitchen_status === 'ready') {
    chime('ready'); if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 300]);
    toast('🎉 Pesananmu sudah siap!', 'ok');
  }
  S.lastStatus[o.code] = o.kitchen_status;
  renderTrack(true);
}
function renderTrack(fromRefresh) {
  const o = S.trackData;
  if (!o) { app.innerHTML = '<div class="empty" style="padding-top:40vh"><div class="spinner" style="margin:auto"></div></div>'; refreshTrack(); return; }
  if (!fromRefresh) S.lastStatus[o.code] = o.kitchen_status;
  const cancelled = o.status === 'cancelled';
  const pending = o.status === 'pending';
  const stepIdx = cancelled ? -1 : pending ? 0 : { none: 1, queued: 1, preparing: 2, ready: 3, served: 4 }[o.kitchen_status] ?? 1;
  const steps = [['📝', 'Diterima'], ['👨‍🍳', 'Dimasak'], ['🔔', 'Siap'], ['✓', 'Selesai']];
  const headline = cancelled ? ['😔', 'Pesanan dibatalkan', o.cancel_reason || 'Silakan hubungi kasir']
    : pending ? ['⏳', 'Menunggu konfirmasi kasir', 'Sebentar ya, pesananmu sedang dicek']
    : o.delivery_status === 'delivered' ? ['🏠', 'Pesanan sudah sampai', 'Selamat menikmati!']
    : o.delivery_status === 'on_the_way' ? ['🛵', 'Sedang diantar', 'Kurir sedang menuju alamatmu']
    : o.kitchen_status === 'ready' ? ['🎉', 'Pesananmu sudah siap!', o.type === 'dine_in' ? 'Pelayan akan segera mengantar ke mejamu' : o.type === 'delivery' ? 'Segera diantar ke alamatmu' : o.pickup_at ? `Siap diambil — jam ambil ${o.pickup_at}` : 'Silakan ambil di counter']
    : o.kitchen_status === 'served' ? ['😋', 'Selamat menikmati!', o.payment_status === 'paid' ? 'Terima kasih sudah memesan' : 'Jangan lupa bayar di kasir ya']
    : o.kitchen_status === 'preparing' ? ['🔥', 'Sedang dimasak', 'Pesananmu sedang disiapkan dapur']
    : ['📋', 'Masuk antrian dapur', o.ahead ? `${o.ahead} pesanan lagi sebelum pesananmu` : 'Pesananmu berikutnya!'];
  const others = S.myOrders.filter((x) => x.code !== o.code);
  app.innerHTML = `<div class="track">
    <div class="row between" style="margin-bottom:16px"><button class="btn btn-sm" id="t-back">← Menu</button><b>${esc(S.settings.store_name)}</b><span class="muted small">#${esc(o.code)}</span></div>
    ${others.length ? `<div class="order-tabs">${S.myOrders.map((x) => `<button class="chip ${x.code === o.code ? 'active' : ''}" data-code="${x.code}">#${x.code}</button>`).join('')}</div>` : ''}
    <div class="track-card ${o.kitchen_status === 'ready' ? 'ready' : ''} ${cancelled ? 'cancel' : ''}">
      <div style="font-size:40px">${headline[0]}</div>
      <h2 style="margin-top:6px">${headline[1]}</h2><div class="muted" style="margin-top:4px">${esc(headline[2])}</div>
      ${o.queue_label && !cancelled ? `<div class="muted small" style="margin-top:16px;font-weight:700;letter-spacing:.08em">NOMOR ANTRIAN</div><div class="big">${esc(o.queue_label)}</div>` : ''}
      ${o.table_name ? `<div class="badge badge-brand" style="margin-top:8px">🪑 ${esc(o.table_name)}</div>` : ''}
    </div>
    ${!cancelled ? `<div class="steps"><div class="bar" style="width:${Math.max(0, Math.min(3, stepIdx - 1)) * 26.67}%"></div>${steps.map(([i, l], k) => `<div class="step ${k + 1 < stepIdx || stepIdx === 4 ? 'done' : k + 1 === stepIdx ? 'now' : ''}"><i>${k + 1 < stepIdx || stepIdx === 4 ? '✓' : i}</i>${l}</div>`).join('')}</div>` : ''}
    ${S.table && !cancelled ? `<div class="help-row"><button class="btn btn-lg" id="t-waiter">🙋 Panggil Pelayan</button><button class="btn btn-lg" id="t-bill">🧾 Minta Bill</button></div>` : ''}
    <div class="card card-pad" style="margin-top:16px">
      <div class="row between" style="margin-bottom:6px"><b>Rincian pesanan</b><span class="badge ${o.payment_status === 'paid' ? 'badge-ok' : 'badge-warn'}">${o.payment_status === 'paid' ? 'Lunas' : 'Bayar di kasir'}</span></div>
      ${o.items.map((i) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line-2);align-items:flex-start"><div><b>${i.qty}×</b> ${esc(i.name)}${i.options.length ? `<div class="muted small">${esc(optText(i.options))}</div>` : ''}${i.note ? `<div class="small" style="color:var(--warn)">“${esc(i.note)}”</div>` : ''}</div><span class="tnum">${rp(i.subtotal)}</span></div>`).join('')}
      <div class="col tnum" style="gap:4px;margin-top:10px">
        <div class="row between muted"><span>Subtotal</span><span>${rp(o.subtotal)}</span></div>
        ${o.promo_discount ? `<div class="row between" style="color:var(--ok)"><span>🎁 ${esc(o.promo_name || 'Promo')}</span><span>−${rp(o.promo_discount)}</span></div>` : ''}
        ${o.discount ? `<div class="row between" style="color:var(--ok)"><span>Diskon</span><span>−${rp(o.discount)}</span></div>` : ''}
        ${o.points_discount ? `<div class="row between" style="color:var(--ok)"><span>⭐ Tukar poin</span><span>−${rp(o.points_discount)}</span></div>` : ''}
        ${o.service ? `<div class="row between muted"><span>Service</span><span>${rp(o.service)}</span></div>` : ''}
        ${o.tax ? `<div class="row between muted"><span>${esc(S.settings.tax_label || 'Pajak')}</span><span>${rp(o.tax)}</span></div>` : ''}
        ${o.delivery_fee ? `<div class="row between muted"><span>Ongkos kirim</span><span>${rp(o.delivery_fee)}</span></div>` : ''}
        <div class="row between" style="font-weight:800;font-size:17px"><span>Total</span><span>${rp(o.total)}</span></div>
        ${o.pickup_at ? `<div class="muted small" style="margin-top:6px">⏰ Jam ambil: <b>${esc(o.pickup_at)}</b></div>` : ''}
        ${o.delivery_address ? `<div class="muted small" style="margin-top:6px">📍 ${esc(o.delivery_address)}</div>` : ''}
        ${o.payment_status === 'paid' ? `<a class="btn btn-soft btn-block" href="/r/?c=${esc(o.code)}" style="margin-top:10px">🧾 Lihat struk digital</a>` : ''}
        ${o.points_earned ? `<div class="notify-on" style="margin-top:8px">⭐ Kamu dapat +${o.points_earned} poin member!</div>` : ''}
      </div>
    </div>
    ${!cancelled && o.kitchen_status !== 'served' ? `<div id="t-notify-box" style="margin-top:12px"></div>` : ''}
    <div id="t-review"></div>
    <div class="help-row"><button class="btn btn-lg" id="t-again">🔁 Pesan sama lagi</button><button class="btn btn-primary btn-lg" id="t-more">＋ Menu lain</button></div>
    <div class="center muted small" style="margin-top:18px">Halaman ini update otomatis. Simpan link ini untuk cek status kapan saja.</div>
  </div>`;
  $('#t-back').onclick = () => { S.tracking = null; const u = new URL(location.href); u.searchParams.delete('o'); history.pushState({}, '', u); renderMenu(); };
  $('#t-more').onclick = $('#t-back').onclick;
  $('#t-again').onclick = () => {
    let added = 0;
    for (const i of o.items) {
      const p = S.products.find((x) => x.id === i.product_id);
      if (!p || p.sold_out) continue;
      const opts = (i.options || []).filter((op) => p.options.some((g) => g.name === op.group && g.choices.some((c) => c.name === op.choice)));
      S.cart.push({ key: uid(), product_id: p.id, qty: i.qty, options: opts, note: i.note || '' }); added++;
    }
    saveCart(); haptic();
    if (!added) return toast('Menu di pesanan ini sedang tidak tersedia', 'warn');
    toast(`${added} menu ditambahkan ke keranjang`, 'ok');
    $('#t-back').onclick(); setTimeout(openCart, 150);
  };
  drawNotify(o);
  drawReview(o);
  $$('[data-code]').forEach((b) => (b.onclick = () => track(b.dataset.code)));
  const call = async (reason) => {
    try { await api.post('/api/public/call-waiter', { table_token: TOKEN, reason }); toast(reason === 'bill' ? '🧾 Bill segera diantar ke mejamu' : '🙋 Pelayan segera datang', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
  };
  if ($('#t-waiter')) { $('#t-waiter').onclick = () => call('help'); $('#t-bill').onclick = () => call('bill'); }
}

// ================================================================ NOTIFIKASI PESANAN SIAP
async function drawNotify(o) {
  const box = $('#t-notify-box'); if (!box) return;
  const codes = store.get('effixia_push_codes', []);
  if (codes.includes(o.code) && (await pushActive())) { box.innerHTML = '<div class="notify-on">🔔 Kamu akan dapat notifikasi saat pesanan siap — boleh tutup halaman ini.</div>'; return; }
  // sudah pernah mengizinkan → langsung daftarkan pesanan baru tanpa bertanya
  if (pushSupported() && Notification.permission === 'granted' && !codes.includes(o.code)) {
    try { await enablePush({ order_code: o.code }); store.set('effixia_push_codes', [...codes, o.code].slice(-20)); return drawNotify(o); } catch { }
  }
  if (pushSupported() && !(isIOS && !isStandalone())) {
    box.innerHTML = '<button class="btn btn-soft btn-lg btn-block" id="t-notify">🔔 Kabari saya saat pesanan siap</button>';
    $('#t-notify').onclick = async () => {
      try { await enablePush({ order_code: o.code }); store.set('effixia_push_codes', [...codes, o.code].slice(-20)); haptic(); toast('Siap! Kamu akan dikabari 🔔', 'ok'); drawNotify(o); }
      catch (e) { toast(e.message, 'bad'); }
    };
  } else if (isIOS && !isStandalone() && window.isSecureContext) {
    box.innerHTML = '<button class="btn btn-soft btn-lg btn-block" id="t-inst">📲 Install app untuk notifikasi pesanan siap</button>';
    $('#t-inst').onclick = () => doInstall(S.settings.store_name);
  }
}

// ================================================================ BAHASA (ID / EN)
// default selalu Bahasa Indonesia (banyak HP di Indonesia memakai bahasa sistem Inggris); EN hanya bila dipilih pelanggan
let LANG = (() => { try { return localStorage.getItem('effixia_lang') || 'id'; } catch { return 'id'; } })();
if (!['id', 'en'].includes(LANG)) LANG = 'id';
function setLang(l) { LANG = l; try { localStorage.setItem('effixia_lang', l); } catch { } document.documentElement.lang = l; }
const pn = (p) => (LANG === 'en' && p.name_en) || p.name;
const pd = (p) => (LANG === 'en' && p.description_en) || p.description || '';
const cn = (c) => (LANG === 'en' && c.name_en) || c.name;
const DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']; const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const scheduleText = (c) => [c.days?.length && c.days.length < 7 ? c.days.map((d) => (LANG === 'en' ? DAYS_EN : DAYS_ID)[d]).join(', ') : '', c.start_time && c.end_time ? c.start_time + '–' + c.end_time : ''].filter(Boolean).join(' · ');
// kamus teks antarmuka (dicocokkan per node teks utuh / pola)
const EN = {
  'Tambah': 'Add', 'Lihat keranjang': 'View cart', 'Keranjang Saya': 'My Cart', 'Kosongkan': 'Clear', 'Kosongkan keranjang?': 'Clear cart?', 'Nama pemesan *': 'Your name *', 'Catatan pesanan': 'Order note', 'Opsional': 'Optional',
  'Subtotal': 'Subtotal', 'Total': 'Total', '⭐ Rekomendasi': '⭐ Recommended', '❤️ Favoritku': '❤️ My favorites', 'Hasil pencarian': 'Search results', 'Lainnya': 'Others',
  'Habis': 'Sold out', 'Belum tersedia jam ini': 'Not available now', 'Wajib · pilih 1': 'Required · pick 1', 'Opsional · boleh lebih dari 1': 'Optional · pick any', 'Gratis': 'Free',
  'Ubah': 'Edit', 'Menunggu konfirmasi kasir': 'Waiting for cashier confirmation', 'Sebentar ya, pesananmu sedang dicek': 'Hang on, we are checking your order',
  'Pesananmu sudah siap!': 'Your order is ready!', 'Pelayan akan segera mengantar ke mejamu': 'Our staff will bring it to your table', 'Silakan ambil di counter': 'Please pick it up at the counter',
  'Selamat menikmati!': 'Enjoy your meal!', 'Terima kasih sudah memesan': 'Thank you for ordering', 'Jangan lupa bayar di kasir ya': 'Please pay at the cashier',
  'Sedang dimasak': 'Being prepared', 'Pesananmu sedang disiapkan dapur': 'The kitchen is preparing your order', 'Masuk antrian dapur': 'In the kitchen queue',
  'Pesananmu berikutnya!': 'You are next!', 'NOMOR ANTRIAN': 'QUEUE NUMBER', 'Diterima': 'Received', 'Dimasak': 'Cooking', 'Siap': 'Ready', 'Selesai': 'Done',
  '🙋 Panggil Pelayan': '🙋 Call Staff', '🧾 Minta Bill': '🧾 Request Bill', 'Rincian pesanan': 'Order details', 'Lunas': 'Paid', 'Bayar di kasir': 'Pay at cashier',
  '🔁 Pesan sama lagi': '🔁 Order again', '＋ Menu lain': '＋ More items', '← Menu': '← Menu', 'Pesanan dibatalkan': 'Order cancelled', 'Silakan hubungi kasir': 'Please contact the cashier',
  'Halaman ini update otomatis. Simpan link ini untuk cek status kapan saja.': 'This page updates automatically. Save the link to check your order anytime.',
  '🛍 Bawa pulang / ambil di kasir': '🛍 Takeaway / pick up at counter', 'Pesan langsung dari HP — tanpa antre': 'Order from your phone — no queue',
  '⏸ Pemesanan online sedang ditutup. Silakan pesan langsung di kasir.': '⏸ Online ordering is closed. Please order at the cashier.', 'Mengirim pesanan…': 'Sending order…', 'Coba lagi': 'Try again',
  '🔔 Kabari saya saat pesanan siap': '🔔 Notify me when ready', '📲 Install app untuk notifikasi pesanan siap': '📲 Install app to get notified', 'Promo': 'Promo',
  'Tukar poin': 'Points redeemed', 'Diskon': 'Discount', 'Service': 'Service', '🍽 Makan di sini': '🍽 Dine in', '🛍 Bawa pulang': '🛍 Takeaway',
  'Bagaimana pesananmu?': 'How was your order?', 'Kirim ulasan': 'Send review', 'Ceritakan pengalamanmu (opsional)': 'Tell us more (optional)', 'Terima kasih atas ulasanmu!': 'Thanks for your review!',
  'Catatan': 'Note', 'Catatan (opsional)': 'Note (optional)', 'Contoh: tidak pakai es': 'e.g. no ice', 'Cari menu favoritmu…': 'Search the menu…', 'Opsional · kumpulkan poin': 'Optional · earn points',
  'Nama kamu (dipanggil saat pesanan siap)': 'Your name (we call it when ready)', 'Isi nama kamu dulu ya': 'Please enter your name', 'Maaf, menu ini sedang habis': 'Sorry, this item is sold out',
  'Pemesanan online sedang ditutup': 'Online ordering is closed', 'Siap! Kamu akan dikabari 🔔': 'Done! We will notify you 🔔', '🎉 Pesananmu sudah siap!': '🎉 Your order is ready!',
  '🙋 Pelayan segera datang': '🙋 Staff is on the way', '🧾 Bill segera diantar ke mejamu': '🧾 Your bill is on the way', 'Menu di pesanan ini sedang tidak tersedia': 'Items in this order are not available',
};
const EN_RX = [
  [/^🪑 (.+) · Makan di tempat$/, '🪑 $1 · Dine in'], [/^(\d+) di keranjang$/, '$1 in cart'], [/^Lihat status pesanan saya \((\d+)\)$/, 'View my orders ($1)'],
  [/^Pesan Sekarang · (.+)$/, 'Order Now · $1'], [/^Tambah · (.+)$/, 'Add · $1'], [/^Perbarui · (.+)$/, 'Update · $1'], [/^(\d+) pesanan lagi sebelum pesananmu$/, '$1 orders ahead of you'],
  [/^(.+) ditambahkan$/, '$1 added'], [/^(\d+) menu ditambahkan ke keranjang$/, '$1 items added to cart'], [/^⭐ Kamu dapat \+(\d+) poin member!$/, '⭐ You earned +$1 member points!'],
  [/^Pembayaran dilakukan di kasir/, 'Please pay at the cashier when you finish, or ask staff for the bill.'], [/^Silakan bayar di kasir/, 'Please pay at the cashier with your queue number.'],
];
function tr(text) {
  if (LANG !== 'en') return text;
  const t = text.trim(); if (!t) return text;
  if (EN[t]) return text.replace(t, EN[t]);
  for (const [re, rep] of EN_RX) if (re.test(t)) return text.replace(t, t.replace(re, rep));
  return text;
}
function translate(root) {
  if (LANG !== 'en' || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) { if (n.parentElement?.closest('[data-noi18n]')) continue; const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
  root.querySelectorAll?.('[placeholder]').forEach((el) => { const v = tr(el.getAttribute('placeholder')); if (v !== el.getAttribute('placeholder')) el.setAttribute('placeholder', v); });
}
function startI18n() {
  document.documentElement.lang = LANG;
  let pending = false;
  new MutationObserver(() => { if (LANG !== 'en' || pending) return; pending = true; requestAnimationFrame(() => { pending = false; translate(document.body); }); })
    .observe(document.body, { childList: true, subtree: true, characterData: false });
  translate(document.body);
}

// ================================================================ ULASAN
async function drawReview(o) {
  const box = $('#t-review'); if (!box || S.settings.review_enabled === '0') return;
  const ready = o.status !== 'cancelled' && (o.payment_status === 'paid' || o.kitchen_status === 'served' || o.status === 'completed');
  if (!ready) return;
  const ex = await api.get(`/api/public/orders/${o.code}/review`).catch(() => null);
  if (!$('#t-review')) return;
  if (ex) { box.innerHTML = `<div class="notify-on" style="margin-top:14px"><span data-noi18n>${'⭐'.repeat(ex.rating)}</span> <span>Terima kasih atas ulasanmu!</span></div>`; return; }
  const TAGS_GOOD = ['Enak', 'Cepat', 'Ramah', 'Bersih', 'Porsi pas']; const TAGS_BAD = ['Lama', 'Kurang enak', 'Pesanan salah', 'Mahal'];
  const TAG_EN = { Enak: 'Tasty', Cepat: 'Fast', Ramah: 'Friendly', Bersih: 'Clean', 'Porsi pas': 'Good portion', Lama: 'Slow', 'Kurang enak': 'Not tasty', 'Pesanan salah': 'Wrong order', Mahal: 'Pricey' };
  let rating = 0; const tags = new Set();
  const draw = () => {
    const list = rating && rating <= 3 ? [...TAGS_BAD, ...TAGS_GOOD] : TAGS_GOOD;
    box.innerHTML = `<div class="card card-pad review-card"><b>Bagaimana pesananmu?</b>
      <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-r="${n}" class="${n <= rating ? 'on' : ''}" aria-label="${n}">★</button>`).join('')}</div>
      ${rating ? `<div class="row wrap" style="gap:6px;justify-content:center">${list.map((t) => `<button class="chip ${tags.has(t) ? 'active' : ''}" data-t="${t}" data-noi18n style="height:32px">${LANG === 'en' ? TAG_EN[t] : t}</button>`).join('')}</div>
        <textarea class="input" id="rv-c" rows="2" placeholder="Ceritakan pengalamanmu (opsional)" style="margin-top:10px"></textarea>
        <button class="btn btn-primary btn-block" id="rv-go" style="margin-top:10px">Kirim ulasan</button>` : ''}</div>`;
    $$('[data-r]', box).forEach((b) => (b.onclick = () => { const c = $('#rv-c', box)?.value; rating = +b.dataset.r; haptic(10); draw(); if (c) $('#rv-c', box).value = c; }));
    $$('[data-t]', box).forEach((b) => (b.onclick = () => { tags.has(b.dataset.t) ? tags.delete(b.dataset.t) : tags.add(b.dataset.t); b.classList.toggle('active'); }));
    if ($('#rv-go', box)) $('#rv-go', box).onclick = async () => {
      try { await api.post(`/api/public/orders/${o.code}/review`, { rating, tags: [...tags], comment: $('#rv-c', box).value }); haptic(20); drawReview(o); }
      catch (e) { toast(e.message, 'bad'); }
    };
  };
  draw();
}

// ================================================================ MODE KIOSK
let kioskIdle; let kioskCount;
async function kioskBoot() {
  startI18n();
  const ok = KIOSK_KEY && (await api.get('/api/public/kiosk/check?k=' + encodeURIComponent(KIOSK_KEY)).catch(() => ({ ok: false }))).ok;
  if (!ok) { app.innerHTML = '<div class="empty" style="padding-top:30vh"><div class="ico">🔒</div><h2>Link kiosk tidak valid</h2><div>Buka link kiosk dari Back Office › Pengaturan › Self-Order.</div></div>'; return; }
  ['click', 'touchstart', 'keydown', 'scroll'].forEach((ev) => document.addEventListener(ev, kioskActivity, { passive: true }));
  kioskAttract();
}
function kioskActivity() {
  clearTimeout(kioskIdle);
  kioskIdle = setTimeout(() => {
    if ($('.kiosk-attract')) return;
    if (!S.cart.length) return kioskReset();
    openModal({ title: LANG === 'en' ? 'Still there?' : 'Masih di sana?', body: `<p>${LANG === 'en' ? 'Your order will be cleared in' : 'Pesanan akan dihapus dalam'} <b id="kc">15</b> ${LANG === 'en' ? 'seconds' : 'detik'}.</p>`,
      foot: `<button class="btn btn-primary btn-lg btn-block" data-close>${LANG === 'en' ? 'Continue ordering' : 'Lanjut pesan'}</button>`,
      onMount: (el) => { let n = 15; kioskCount = setInterval(() => { n--; if ($('#kc', el)) $('#kc', el).textContent = n; if (n <= 0) { clearInterval(kioskCount); kioskReset(); } }, 1000); },
      onClose: () => clearInterval(kioskCount) });
  }, 90000);
}
function kioskReset() {
  clearInterval(kioskCount); $$('.modal-backdrop').forEach((x) => x.remove());
  S.cart = []; saveCart(); S.me = { name: '', phone: '' }; S.search = '';
  kioskAttract();
}
function kioskAttract() {
  const s = S.settings;
  scrollTo(0, 0);
  app.innerHTML = `<div class="kiosk-attract">
    <div class="ka-logo">${esc(s.logo_emoji || '🍽️')}</div><h1>${esc(s.store_name)}</h1>
    <div class="ka-sub">${LANG === 'en' ? 'Order here, pay at the cashier' : 'Pesan di sini, bayar di kasir'}</div>
    ${(S.promos || []).filter((p) => Pricing.isActive(p)).slice(0, 2).map((p) => `<div class="ka-promo">🎁 <b>${esc(p.name)}</b> · ${esc(Pricing.describe(p))}</div>`).join('')}
    <div class="ka-btns"><button class="ka-btn" data-k="dine_in"><span>🍽</span>${LANG === 'en' ? 'Dine in' : 'Makan di sini'}</button><button class="ka-btn" data-k="take_away"><span>🛍</span>${LANG === 'en' ? 'Takeaway' : 'Bawa pulang'}</button></div>
    ${s.lang_en !== '0' ? `<button class="btn btn-ghost" id="ka-lang" style="color:#fff">${LANG === 'en' ? '🇮🇩 Bahasa Indonesia' : '🇬🇧 English'}</button>` : ''}</div>`;
  $$('.ka-btn').forEach((b) => (b.onclick = () => { S.kioskType = b.dataset.k; haptic(); renderMenu(); kioskActivity(); }));
  if ($('#ka-lang')) $('#ka-lang').onclick = () => { setLang(LANG === 'en' ? 'id' : 'en'); kioskAttract(); };
}
function kioskDone(o) {
  chime('ready');
  let n = 15;
  app.innerHTML = `<div class="kiosk-attract kiosk-done"><div class="ka-logo" style="background:#12a46a">✓</div>
    <h1>${LANG === 'en' ? 'Order received!' : 'Pesanan diterima!'}</h1>
    ${o.queue_label ? `<div class="ka-sub">${LANG === 'en' ? 'Your number' : 'Nomor antrian'}</div><div class="ka-num">${esc(o.queue_label)}</div>` : `<div class="ka-num" style="font-size:9vmin">${esc(o.customer_name)}</div>`}
    <div class="ka-sub">${LANG === 'en' ? 'Please pay at the cashier' : 'Silakan bayar di kasir'} · <b>${rp(o.total)}</b></div>
    <button class="btn btn-lg" id="ka-new" style="margin-top:3vh">${LANG === 'en' ? 'New order' : 'Pesanan baru'} (<span id="ka-c">${n}</span>)</button></div>`;
  $('#ka-new').onclick = kioskReset;
  clearInterval(kioskCount);
  kioskCount = setInterval(() => { n--; if ($('#ka-c')) $('#ka-c').textContent = n; if (n <= 0) kioskReset(); }, 1000);
}
